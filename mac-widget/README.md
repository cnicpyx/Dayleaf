# 页间 macOS 小组件

小组件显示未完成数量、星标和目标日期。小号和中号最多显示 3 项，大号最多显示 8 项。点击任意位置可打开已安装的 Dayleaf。星标任务排在前面，其余任务按目标日期排列。日期按 Mac 本地时间判断。

## 安装与使用

1. 使用 macOS 14 或更新系统。把 `Dayleaf.app` 和 `DayleafCompanion.app` 放进“应用程序”目录。先在页间中保存一次清单，再打开小组件助手。菜单栏会出现叶片图标。
2. 在桌面空白处点按右键，选择“编辑小组件”，搜索“页间”，选择尺寸并添加。首次安装后需先启动一次助手，系统才会在[小组件列表](https://developer.apple.com/documentation/widgetkit/creating-a-widget-extension)中显示它。
3. 助手默认读取 `~/.dayleaf/widget.json`。如果使用自定义数据目录，点按叶片图标，选择“选择数据目录…”，指向包含 `widget.json` 的文件夹。菜单栏支持“立即刷新”和“恢复默认目录”。
4. 保持助手运行以获取新内容。需要随开机启动时，在“系统设置”的“通用”中找到登录项，添加 `DayleafCompanion.app`。

助手约每 15 秒检查一次本地文件。可见内容变化时，它会[请求系统刷新](https://developer.apple.com/documentation/widgetkit/widgetcenter)。实际显示时间受 macOS 调度影响。退出助手后，小组件保留上次的待办内容。

## 从源码构建

构建小组件需要 macOS、Xcode 15 或更新版本、XcodeGen 和本机可用的 Apple 开发签名身份。将命令中的示例 Team ID 替换为该签名团队的 10 位标识。

```sh
cd mac-widget
./build.sh ABCDE12345
open .build/Build/Products/Release
```

生成的 `DayleafCompanion.app` 已内嵌小组件扩展。也可先运行 `xcodegen generate`，用 Xcode 打开 `DayleafWidget.xcodeproj`，为两个目标选择同一个签名团队，运行 `DayleafCompanion` 方案。

## 本地数据与隐私

菜单栏助手只读取所选目录内的 `widget.json`。共享副本只保留更新时间、未完成总数和前 8 项的编号、标题、目标日期及星标。每个标题最多保留 180 个字符。桌面上会直接显示待办标题。助手和小组件均不发起网络请求。

若菜单栏显示“无法写入小组件”，请检查助手和小组件的签名团队与 `DAYLEAF_GROUP` 是否一致。二者使用同一共享目录 `团队标识.app.dayleaf.widget` 传递待办摘要。
