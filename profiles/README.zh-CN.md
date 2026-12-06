# 版本配置目录 (`profiles/`)

默认构建会将本目录顶层的全部 **44 个 JSON 配置文件** 内嵌到可执行文件中（支持通过 `--profiles-dir` 覆写）。

- **顶层 `java-*.json`**：已验证并启用的 37 个 Minecraft Java 版本与 7 个大型生物群系（Large Biomes）预设。
- **`staging/`**：暂存的新版候选配置（如 `26.2` / `26.3`）。
- **`templates/future.json`**：新版本规则导入模板，可通过 `scripts/import-profile.py` 从官方服务端 JAR 提取注册表与数据包哈希：

```powershell
python scripts/import-profile.py --java-version 26.3 --pack C:\path\to\server.jar --output profiles/staging/java-26.3.json
```
