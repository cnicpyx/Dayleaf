# 页间命令行

桌面版和命令行默认共用主目录下的 `.dayleaf` 文件夹。操作本地清单无需网络。

## 运行

自行构建的桌面包自带命令行运行环境，运行时无需另装 Node.js。Windows 下在解压后的 Dayleaf 目录里打开 PowerShell。

```powershell
.\resources\dayleaf.cmd list
.\resources\dayleaf.cmd add "周报" --due 2027-01-08 --repeat weekly
```

在 macOS 上把 Dayleaf 移入“应用程序”后，可在终端运行以下命令。

```sh
/Applications/Dayleaf.app/Contents/Resources/dayleaf list
/Applications/Dayleaf.app/Contents/Resources/dayleaf add "周报" --due 2027-01-08 --repeat weekly
```

使用源码时，安装 Node.js 22.12 或更新版本。在项目目录依次运行 `npm ci` 和 `npm run node`。随后可执行以下命令。

```sh
node out/dayleaf.cjs help
node out/dayleaf.cjs list
```

本地构建的桌面包内也有可独立运行的 `dayleaf.cjs`，位于 Windows 的 `resources` 或 macOS 的 `Dayleaf.app/Contents/Resources` 目录。可以把它复制到其他位置。

以下示例用 `dayleaf` 作为 `node out/dayleaf.cjs` 的简写。使用源码时也可以在构建后运行 `npm link` 注册同名命令。

首次试用可以加上 `--home ./demo` 将数据放到独立目录。指定目录后，后续每条命令应使用相同的 `--home`，也可以改用环境变量 `DAYLEAF_HOME`。

```sh
dayleaf --home ./demo add "准备会议资料"
dayleaf --home ./demo list
```

## 在脚本中编辑任务

1. 先执行 `dayleaf pages` 和 `dayleaf list --all`，根据页面和任务的 `id` 定位目标。
2. 新建任务后保留返回的 `id` 和 `updatedAt`。修改前传入 `--if-updated-at`，若任务已变化就重新读取。
3. 编辑整页前先读 `dayleaf markdown`，保存原文 `text` 和内容版本 `revision`。写入时用 `--if-match` 检查版本。
4. 需要同步时显式执行 `dayleaf sync`。命令行的普通增删改查只操作本地文件。

除帮助和 Markdown 原文模式外，成功时标准输出为一份 JSON。失败时退出码为 1，标准错误流返回包含 `error` 字段的 JSON。可以直接解析，无需识别中文提示。

## 页面与任务

```sh
dayleaf page-add "工作"
dayleaf pages
dayleaf add "检查图注" --page "工作" --due 2027-01-15 --note "核对第 3 和第 5 页" --star
dayleaf add "提交周报" --page "工作" --due 2027-01-08 --repeat weekly
dayleaf list --page "工作"
dayleaf list --due 2027-01-15 --star
dayleaf list --done
dayleaf list --all
```

默认列出所有页面的未完成任务。星标优先，其次按目标日期排序。`--done` 仅列出已完成任务，`--all` 同时列出两者。页面可以使用 ID 或唯一名称。未指定页面时，新建任务和读写 Markdown 都使用默认页面 `inbox`。

下例中的 ID 和时间需替换为查询结果中的实际值。

```sh
dayleaf edit ID --title "检查最终图注" --due 2027-01-16 --unstar
dayleaf edit ID --page inbox --due none
dayleaf done ID --if-updated-at "2027-01-13T08:15:00.000Z"
dayleaf undo ID
dayleaf delete ID
```

`edit` 可修改 `--title`、`--note`、`--page`、`--due`、`--repeat`，还可使用 `--star` 或 `--unstar`。清除目标日期时，循环一并取消。`progress` 为已消耗的时间百分比。没有目标日期时该字段为 `null`。

| 循环参数 | 周期 |
| --- | --- |
| `none` | 不重复 |
| `daily` | 每天 |
| `weekdays` | 周一至周五 |
| `weekly` | 每周 |
| `monthly` | 每月 |
| `yearly` | 每年 |

循环任务需要目标日期。执行 `done` 后，原 ID 继续用于下一期，`completedId` 对应本期的完成记录。例如每月 31 日的任务会在 2 月落到月底，再在 3 月回到 31 日。重复发送 `done` 会继续推进周期，所以自动化任务建议带上 `--if-updated-at`。对已完成记录使用 `undo` 会单独重新打开这条记录，下一期仍保留。

## 编辑 Markdown

```sh
dayleaf markdown --page "工作"
dayleaf markdown --page "工作" --raw > work.md
dayleaf markdown --page "工作" --file work.md --if-match "上次读取的 revision"
dayleaf markdown --page "工作" --stdin < work.md
```

`--file` 和 `--stdin` 都会替换整页。请保留所有仍需存在的待办行，省略的待办会被删除。`- [ ] 任务` 表示未完成，`- [x] 任务` 表示已完成。该页面也可以包含标题、普通列表和段落。只改一个任务时，直接使用 `edit` 更方便。

## 同步与额度

先在自己的 WebDAV 服务上准备一个独立目录。优先使用 HTTPS，并确保服务器支持强 ETag。

> ETag 是服务器发给文件的版本标识。页间用它发现其他设备在同步期间提交的修改。

以下示例适用于 Bash。密码从标准输入读取，避免在命令参数和终端历史中留下明文。

```sh
read -rsp "WebDAV 密码 " DAV_PASSWORD
printf '%s' "$DAV_PASSWORD" | dayleaf config --url "https://example.org/dav/dayleaf/" --username "alice" --password-stdin
unset DAV_PASSWORD
dayleaf config --folder ./assets/ --show-quota true --share-quota false
dayleaf config
dayleaf sync
dayleaf quota
```

`config` 仅显示账号、密码是否已配置。桌面端将凭据明文保存在本机 `settings.json` 中，建议使用专门的应用密码，并将数据目录放在自己的私人文件夹内。同步不会上传配置文件。更换目录地址或账号时会清除旧密码。`config --url ""` 清空连接信息。`--auto-sync true` 控制图形界面的自动同步。

`quota` 读取[本机 Codex 额度快照](quota.md)，没有记录时返回 `null`。默认不同步额度。要在其他设备查看该快照，可在记录所在电脑上运行 `dayleaf config --share-quota true` 后同步。关闭分享会停止上传新的额度记录，服务器上原有的快照仍会保留。
