"""Render the Chinese benchmark tables from the recorded HTTP runs."""
from pathlib import Path
import json
import statistics

def main():
    folder=Path(__file__).resolve().parent
    data=json.loads((folder/"results.json").read_text())
    assert len(data["maps"])==10 and len(data["search"])==36 and data["mixedLoad"]
    text=[f"# Windows x64 后端性能实测\n",
          f"引擎 `{data['engineBuild']}`，上游 `{data['upstreamSha']}`。本机 Intel Core Ultra 7 270K Plus，{data['logicalCpus']} 个逻辑处理器。数值来自 Release 服务在回环 HTTP 上的运行。原始逐轮耗时、结果摘要、工作集和峰值保存在 [results.json](results.json)。\n",
          "## 瓦片\n",
          "Java 1.21.1，主世界，种子 0，Y=64，256×256。冷请求每次换一个瓦片横坐标，热请求固定同一内容键并读取完整响应体。每组先执行并记录首轮，持续预热至少 5 秒，再取 10 轮。P95 用最近秩法，在 10 轮中等于最大值。耗时含 HTTP 传输和客户端接收。\n",
          "| 路径 | 图层 | LOD | 缓存 | 首轮 ms | 中位 ms | P95 ms | 进程工作集 MiB |",
          "|---|---|---:|---|---:|---:|---:|---:|"]
    for r in data["maps"]:
        t=r["ms"];text.append(f"| {r['mode']} | {r['layer']} | {r['lod']} | {r['cache']} | {t['first']:.2f} | {t['median']:.2f} | {t['p95']:.2f} | {r['workingMiB']:.1f} |")
    text+=["\n## 寻种\n","同一负正对称闭区间按有符号升序分片。计时从 POST 创建任务开始，到 SSE 交付已持久化的 completed 快照结束。每组预热至少 5 秒，再做 10 轮。同一负载的所有线程数组合和指令路径均核对命中、未知项和见证的 SHA-256。枚举吞吐使用区间大小除以端到端耗时。低 48 位预筛次数和进入完整谓词的数量由 SQLite 同一批事务记录。\n",
           "| 负载 | 闭区间 | 每轮枚举 | 经过低 48 位检查 | 进入完整谓词 | 命中 | 未知 |",
           "|---|---|---:|---:|---:|---:|---:|"]
    labels={"placement":"村庄候选位置","biomeStructure":"范围群系＋村庄可行性","spawnFourHuts":"估算出生点＋四小屋＋两两距离"}
    for k,v in labels.items():
        r=next(i for i in data["search"] if i["workload"]==k)
        n=r["seeds"];text.append(f"| {v} | [{-n//2}, {n//2-1}] | {n:,} | {r['baseTrials']:,} | {r['fullChecks']:,} | {r['matches']} | {r['unknown']} |")
    text+=["\n位置负载用原点半径 48 的村庄候选。组合负载在半径 24 的步长 8 网格寻找平原或森林，并要求原点 320 格内有群系可行的村庄。四小屋负载要求估算出生点 1,024 格内至少四个群系可行的女巫小屋，任意两锚点距离 ≤512 格。\n",
           "| 负载 | workers | 标量 枚举/s | AVX2 枚举/s | 多核增益¹ | 同线程 AVX2/标量 | AVX2 中位/P95 ms | AVX2 base/s | AVX2 完整判定/s |",
           "|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for k,v in labels.items():
        rows={(i["workers"],i["mode"]):i for i in data["search"] if i["workload"]==k}
        base=rows[1,"scalar"]["seedsPerSec"]["median"]
        for w in (1,4,8,16,20,24):
            x=rows[w,"scalar"];y=rows[w,"avx2"];sx=x["seedsPerSec"]["median"];sy=y["seedsPerSec"]["median"];t=y["ms"]
            text.append(f"| {v} | {w} | {sx:,.0f} | {sy:,.0f} | {sx/base:.2f}× | {sy/sx:.2f}× | {t['median']:.1f} / {t['p95']:.1f} | {y['baseTrialsPerSec']:,.0f} | {y['fullChecksPerSec']:,.0f} |")
    text+=["\n¹ 同一任务下，多线程标量的中位吞吐除以单线程标量。整数结构放置、出生点和结构可行性继续调用标量上游。AVX2 的主要收益来自主世界的成批气候和群系采样。短区间吞吐含建任务、事务提交及通知成本。\n",
           "## 地图与搜索同时运行\n",
           "| 指标 | 首轮 ms | 中位 ms | P95 ms | 目标 P95 |","|---|---:|---:|---:|---:|"]
    for name,key,limit in [("16 个搜索 worker 运行时的单点 HTTP 取样","sampleMs",100),("暂停请求至观察到已提交 paused","pauseMs",250)]:
        t=data["mixedLoad"][key];text.append(f"| {name} | {t['first']:.2f} | {t['median']:.2f} | {t['p95']:.2f} | ≤{limit} ms |")
    text+=["\n## 复测\n","从仓库根目录运行以下命令。基准创建独立临时数据库，记录最新的 Release 构建身份。\n",
           "```powershell\npython benchmarks/run.py\npython benchmarks/report.py\n```\n",
           "本表覆盖本机后端 HTTP 性能。WebGL 帧时间、GPU 上传和另一台干净 Windows 虚拟机的启动属于独立验收项。"]
    (folder/"REPORT.zh-CN.md").write_text("\n".join(text).replace("\\`","`")+"\n",encoding="utf-8")
if __name__=="__main__":
    main()
