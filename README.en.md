# Dayleaf · 页间

[中文说明](README.md) · [Blank page](docs/preview.png) · [Markdown preview](docs/markdown.png) · [Phone layout](docs/mobile.png) · [Compact window](docs/compact.png) · [Security and privacy](SECURITY.md) · [MIT license](LICENSE)

Dayleaf keeps tasks and Markdown notes on the same page. Write `- [ ] Send weekly update` in a note, switch to the list and set the task to repeat every Friday.

Dayleaf runs on Windows, macOS and Android. It works offline without an account or subscription. You can sync devices through your own WebDAV server. The interface is in Simplified Chinese.

![Recurring tasks, calendar and Codex usage in Dayleaf](docs/tasks.png)

The screenshots use sample tasks and simulated Codex plan and usage data.

## Try it locally

With Node.js 22.12 or later, run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed in the terminal. The browser preview keeps its own data in the browser. It has no access to the desktop database, Codex sessions or WebDAV.

For local files, command-line access and sync, build and start the desktop app in the same directory.

```sh
npm run build
npm start
```

## Work with tasks

Press `N` to add a task. Select **日期** to set a due date and a daily, weekday, weekly, monthly or yearly schedule. The bar shows how much time has elapsed through the end of the due date in local time. Checking a recurring task records that completion and schedules the next occurrence.

Switch to **Markdown** to add text and tasks such as `- [ ] Book train tickets`. Save with **完成**, `Ctrl S` or `⌘ S`. You can check tasks in the preview. Removing a task line and saving also removes the task from the list. Imported images go to `./assets/` under the data directory by default. Change the folder in **设置**. Each image can be up to 6 MiB.

## Use the command line

The desktop app and command line share `~/.dayleaf/` by default. Set `DAYLEAF_HOME` to use a different directory.

```sh
node out/dayleaf.cjs add "Send weekly update" --due 2027-01-08 --repeat weekly
node out/dayleaf.cjs list
node out/dayleaf.cjs markdown --raw
node out/dayleaf.cjs help
```

To avoid overwriting a newer edit, read the JSON returned by `list` and pass the task's `updatedAt` to `edit --if-updated-at`. See the [CLI guide](docs/cli.md) for local launchers, Markdown imports and sync commands.

## Optional sync and privacy

Create a dedicated directory on a trusted HTTPS WebDAV server. Under **设置 → WebDAV 同步**, enter the directory URL and credentials, then choose **保存并同步**. Start on the device that already has your data. Repeat on the other devices using the same directory. Automatic sync runs at startup and every five minutes while the app is visible if enabled.

> WebDAV lets Dayleaf read and write files on your server. The server must support GET, PUT, strong ETags and conditional writes. An ETag identifies a file version so Dayleaf can detect changes made by another device during sync.

- Tasks merge individually. Concurrent edits to the same task or page text keep the version with the later timestamp. Save and sync before switching devices.
- The server can read synced content, including retained deletion records and images. Use a dedicated app password. Desktop credentials are stored in plain text in local `settings.json`. Android encrypts settings with a system key. Settings stay on the device.
- The footer reads [Codex usage](docs/quota.md) from local session records. It shows the latest available snapshot, which can be stale. Sharing the summary through WebDAV requires explicit opt-in on desktop.

## Build local packages

Run these commands after installing dependencies. Desktop builds create ZIP files in `release/` on your machine.

| Target | Command or guide |
| --- | --- |
| Windows x64 | On Windows, run `npm run package -- --win --x64 --publish never` |
| macOS on Apple silicon and Intel | On a Mac, run `npm run package -- --mac --arm64 --x64 --publish never` |
| Android 8.0+ | Run `npm run web`, then follow the [Android guide](android/README.md) with JDK 17 and Android SDK 35 |

## Widgets

Android builds include a home screen widget. Keep your signing key for future updates. If you change keys, sync and verify your data on another device before uninstalling the old build.

The [native macOS widget](mac-widget/README.md) is a separate companion project requiring macOS 14+, Xcode, XcodeGen and a signing team. Both desktop platforms include an [always-on-top task window](docs/compact.png) that you can open from **设置**.
