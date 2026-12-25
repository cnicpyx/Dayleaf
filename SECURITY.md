# 页间的数据与隐私

## 本机数据

桌面版默认将数据保存在 `~/.dayleaf/`。Windows 上对应 `%USERPROFILE%\.dayleaf\`。备份清单时，请同时保存 `data.json` 和图片目录。`data.bak.json` 保存上一次修改前的清单。

桌面版的 `settings.json` 以明文保存 WebDAV 凭据，请限制其他人访问这个文件。Android 版使用系统密钥加密设置。卸载 Android 应用会清除本机数据。

## WebDAV 同步

开启同步后，页间将任务、笔记和导入的图片发往你指定的服务器。服务器可以读取这些内容，包括为避免旧任务重新出现而保留的删除记录。建议使用可信的 HTTPS 地址、独立目录和专用应用密码。

同步不会上传本机配置文件。若需要长期版本历史，请另行备份清单和图片。

## 额度与屏幕显示

桌面版默认显示本机最近的 Codex 额度。设置中的“底部显示 Codex 额度”控制底栏显示。命令行的 `quota` 可单独查询。

“同步 Codex 额度摘要到其他设备”默认关闭。开启后，使用相同 WebDAV 目录的设备可以读取摘要。关闭分享后，先前已同步的摘要仍会保留。详见[额度说明](docs/quota.md)。

分享屏幕时，请留意桌面小组件中的待办标题、底部额度、终端输出和设置中的账号信息。

## Privacy at a glance

Dayleaf stores tasks and images locally. Desktop WebDAV credentials are stored in plain text in `settings.json`. Android encrypts settings with a system key. Use a dedicated app password and a trusted HTTPS server. The server can read synced notes, tasks, deletion records and images.

Codex usage appears locally by default. Sharing it through WebDAV is optional. Turning sharing off leaves previously synced summaries in place.
