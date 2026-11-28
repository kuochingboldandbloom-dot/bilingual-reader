# bet③：API Key 用 safeStorage 加密落盘，启动时自动迁移明文

日期：2026-11-28

## 背景
bet①/② 的 key 以明文写在 `%APPDATA%\bilingual-reader\settings.json`。bet③ 做设置页，用户会在界面里粘贴 key，需要决定：密钥怎么存、旧明文怎么办、本机加密不可用怎么办。

## 决定
- 落盘字段改为 `apiKeyEnc`（`safeStorage.encryptString` 后的 base64）；保存新 key 时删除旧的明文 `apiKey` 字段。
- 启动时 `migrateApiKey`：若文件里有明文 `apiKey` 且加密可用，立即转为 `apiKeyEnc` 并删除明文；用户无感。
- `safeStorage.isEncryptionAvailable()` 为 false（极少数 Linux 无 keyring 的场景）时退回明文保存，并在设置页明确提示「本机不支持系统加密」；`SettingsView.secureStorage` 把这个状态暴露给渲染层。
- 渲染进程永远拿不到完整 key：`SettingsView` 只给 `apiKeyMasked`（`sk-****1234`）；设置页输入框留空 = 不修改，只有用户刚输入的新值才经 `settings:save / testConnection` 进入主进程。
- Windows 上 Electron 的 safeStorage 走 DPAPI，密文绑定当前 Windows 用户账户；换机器/重装系统后密文无法解密，需在设置页重新填 key。这是可接受的代价：key 填一次只要几秒。

## 备选与否决理由
- 继续明文存：与"设置页"同时交付一个明知更弱的方案，不合理。
- 用 master key 自己做 AES：要解决 master key 放哪，最终还是要落到系统密钥库，等于重做 safeStorage 且更容易出错。
- 存 Windows 凭据管理器（keytar）：多一个原生依赖，安装/打包风险高；safeStorage 是 Electron 内置，零依赖。
- 迁移时弹窗让用户确认：多一步无意义的打断，迁移是严格变安全的操作。

## 后果
- 主进程改动需重启程序生效；用户第一次用 bet③ 启动时明文 key 自动消失。
- 探针 `spikes/safestorage-probe.cjs` 已验证本机（Electron 44.11.6 / win32）加密可用、往返正确，验证后删除。
- `loadSettings` 每次都从磁盘读并解密（设置页保存后立即生效），单次成本微秒级，可忽略。
