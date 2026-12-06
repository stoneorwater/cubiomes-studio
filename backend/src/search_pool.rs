use crate::common::*;
use std::{
    collections::VecDeque,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Condvar, Mutex,
    },
    thread::{self, JoinHandle},
};

struct Task {
    token: Arc<AtomicBool>,
    work: Box<dyn FnOnce() + Send>,
}
#[derive(Default)]
struct Queue {
    tasks: VecDeque<Task>,
    closed: bool,
}
#[derive(Default)]
struct Shared {
    queue: Mutex<Queue>,
    wake: Condvar,
}
pub struct SearchPool {
    shared: Arc<Shared>,
    workers: Vec<JoinHandle<()>>,
}
impl SearchPool {
    pub fn new(size: usize, start: fn(usize)) -> std::io::Result<Self> {
        let mut pool = Self {
            shared: Default::default(),
            workers: Vec::with_capacity(size),
        };
        for i in 0..size {
            let shared = pool.shared.clone();
            pool.workers
                .push(
                    thread::Builder::new()
                        .name(format!("seed-{i}"))
                        .spawn(move || {
                            start(i);
                            loop {
                                let task = {
                                    let queue = shared.queue.lock().unwrap();
                                    let mut queue = shared
                                        .wake
                                        .wait_while(queue, |q| q.tasks.is_empty() && !q.closed)
                                        .unwrap();
                                    if queue.closed {
                                        return;
                                    }
                                    queue.tasks.pop_front().unwrap()
                                };
                                if !task.token.load(Ordering::Acquire) {
                                    // Dropping the sender on panic also wakes its coordinator.
                                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(
                                        task.work,
                                    ));
                                }
                            }
                        })?,
                );
        }
        Ok(pool)
    }
    pub fn stop(&self, token: &Arc<AtomicBool>) {
        token.store(true, Ordering::Release);
        self.shared
            .queue
            .lock()
            .unwrap()
            .tasks
            .retain(|t| !Arc::ptr_eq(&t.token, token));
    }
    pub fn map<T: Send + 'static>(
        &self,
        token: &Arc<AtomicBool>,
        n: usize,
        work: impl Fn(usize) -> R<T> + Send + Sync + 'static,
    ) -> R<Vec<T>> {
        let (send, recv) = mpsc::channel();
        let work = Arc::new(work);
        {
            let mut queue = self.shared.queue.lock().unwrap();
            if token.load(Ordering::Acquire) {
                return Err(conflict("STATE_CONFLICT"));
            }
            for i in 0..n {
                let send = send.clone();
                let work = work.clone();
                queue.tasks.push_back(Task {
                    token: token.clone(),
                    work: Box::new(move || {
                        let _ = send.send((i, work(i)));
                    }),
                });
            }
        }
        drop(send);
        self.shared.wake.notify_all();
        // Removed tasks drop their senders immediately. Only active work of
        // this generation can keep this receiver waiting.
        let mut parts: Vec<_> = recv.into_iter().collect();
        if token.load(Ordering::Acquire) {
            return Err(conflict("STATE_CONFLICT"));
        }
        if parts.len() != n {
            return Err(internal("seed worker panicked"));
        }
        parts.sort_unstable_by_key(|v| v.0);
        parts.into_iter().map(|(_, v)| v).collect()
    }
}
impl Drop for SearchPool {
    fn drop(&mut self) {
        self.shared.queue.lock().unwrap().closed = true;
        self.shared.wake.notify_all();
        for worker in self.workers.drain(..) {
            let _ = worker.join();
        }
    }
}
