# 联调样例与自动化测试 (`fixtures/`)

本目录包含 OpenAPI 契约（[openapi.json](openapi.json)）、CBT1 二进制瓦片样例与回归测试脚本。

在仓库根目录执行：

```powershell
.\scripts\build.ps1
python fixtures/check_integration.py
python fixtures/jobs_contract.py
python fixtures/v4_contract.py
python fixtures/v5_portable.py
python fixtures/differential.py
```
