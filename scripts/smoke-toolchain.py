"""Run after dot-sourcing scripts/toolchain.ps1. Verify C, AVX2, C++ and Rust in one executable."""
import subprocess
import tempfile
from pathlib import Path

with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)
    def run(*args):
        subprocess.run(args,cwd=path,check=True)
    (path/"vector.c").write_text("""#include <immintrin.h>
void double4(const double *a,double *b) {
    __m256d x=_mm256_loadu_pd(a);
    _mm256_storeu_pd(b,_mm256_add_pd(x,x));
}
""")
    (path/"bridge.cpp").write_text("""extern "C" void double4(const double*,double*);
extern "C" double result() {
    double a[4]={1.25,2.5,3.75,4.5}, b[4];
    double4(a,b);
    return b[0]+b[1]+b[2]+b[3];
}
""")
    (path/"smoke.rs").write_text("""extern "C" { fn result() -> f64; }
fn main() {
    assert!(std::is_x86_feature_detected!("avx2"));
    assert_eq!(unsafe {result()},24.0);
    println!("Rust + C++ + C/AVX2 = 24.0");
}
""")
    run("gcc","-mavx2","-ffp-contract=off","-O2","-c","vector.c")
    run("g++","-O2","-c","bridge.cpp")
    run("ar","rcs","libsmoke.a","bridge.o","vector.o")
    run("rustc","+stable-x86_64-pc-windows-gnu","-C","linker=gcc","smoke.rs","-L",".","-l","static=smoke","-o","smoke.exe")
    run(str(path/"smoke.exe"))
    run("node","-e","if (2147483648n+1n!==2147483649n) process.exit(1); console.log(process.version)")
