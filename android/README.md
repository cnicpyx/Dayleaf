# 页间 Android 版

页间支持 Android 8.0 及以上版本。建议先将 Android 系统 WebView 更新到 103 或更新版本。

> WebView 是 Android 显示网页内容的系统组件。页间的页面和脚本都装在安装包里，开启飞行模式也能新建和编辑待办。

## 从源码构建

开发环境需要 Node.js 22.12 或以上版本、JDK 17、Android SDK Platform 35 和 Build Tools 35.0.0。将 `ANDROID_HOME` 指向 SDK 所在目录。在仓库根目录运行以下命令。

```sh
npm ci
npm run web
cd android
./gradlew :app:assembleLocal
```

Windows 使用 `gradlew.bat`。安装包位于 `android/app/build/outputs/apk/local/app-local.apk`。修改界面后重新运行 `npm run web`，Gradle 会把生成的资源打包到应用中。

本地构建的 `local` 版本使用当前环境的 Android 测试证书。

**覆盖安装需要相同签名。** 若准备长期自用，可在 Android Studio 的签名向导中选择 `release`，用自己的密钥签名。请在仓库外加密备份签名密钥和密码。

## 安装和小组件

1. 将自己构建的 APK 复制到手机并安装。打开页间，添加一项待办。
2. 长按主屏空白处，在小组件列表中选择「页间待办」，拖到主屏。长按组件可以调整大小。
3. 小组件展示未完成总数，星标排在前面，其余按目标日期排列。高度决定显示的条数，最多 5 条。点按小组件可以打开应用。

## 数据和换机

图片默认复制到应用私有目录的 `./assets/`，每张上限 6 MiB。可以在「设置」中改为 `./读书笔记/插图/`。设置文件使用 Android 系统密钥加密。清单、图片和供小组件读取的摘要保存在应用私有目录。

卸载会清除本机数据。换机或更换签名证书前，请先同步到自己的 WebDAV 目录，在另一台设备上核对清单和图片。安装后重新填写同一目录地址和账号，再点「保存并同步」。

> WebDAV 是文件服务器常用的一种读写协议。建议用 HTTPS 地址。使用 HTTP 会明文传输账号、密码和清单内容。

若希望手机底部显示 Codex 额度，可在桌面版开启「同步 Codex 额度摘要到其他设备」。先在桌面同步一次，再在手机同步。

[返回项目首页](../README.md) · [安全与隐私](../SECURITY.md)
