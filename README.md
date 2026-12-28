# CrossHid 设备库

CrossHid 的设备支持全部放在这里——**一个设备一个目录**，容器（另一个仓库）
只负责解释这些声明，不含任何设备知识。

```
langtu.t88/
├── device.toml        协议声明（必需）——字段见容器仓库的 docs/设备描述规范.md
├── ui/                设备界面（可选）——沙箱 Webview 里运行
├── fixtures/*.pcap    抓包夹具（开发用，不进安装包）
└── README.md          该设备的逆向记录（可选）
```

## 怎么用

设备库本身不含代码，所有工具都在容器仓库（`crosshid`）：

```powershell
# 1. 编译成容器运行时用的目录（不含 fixtures）
crosshid build --src <本仓库> --out <某目录>/devices

# 2. 校验设备包（需要抓包夹具）
crosshid verify --pack langtu.t88 --fixture langtu.t88/fixtures/*.pcap

# 3. 回放验证（引擎行为 == 官方驱动行为）
crosshid replay --pack langtu.t88 --fixture langtu.t88/fixtures/*.pcap --var effect=6 --var level=5

# 4. 真机验证
crosshid read   --pack langtu.t88 --cap brightness
crosshid action --pack langtu.t88 --cap light_effect --var effect=7
```

开发时通常这样：容器仓库里有 `tools/sync-devices.ps1`，
把本仓库编译进 `<容器仓库>/devices`（含 fixtures），然后容器就能直接跑。

## 加一个新设备

1. 抓包（容器仓库 `tools/capture_raw.ps1`，需要管理员 + USBPcap）
2. `crosshid pcap --file <抓包>` 看清厂商驱动发了什么帧
3. 照抄同协议族的包，改 `device.toml`
4. `crosshid verify` / `replay` 直到通过
5. 真机 `read` / `action` 验证
6. 需要的话补 `ui/`

## 约定

| 项 | 约定 |
|---|---|
| 目录名 | `<vendor>.<model>`，与 `device.toml` 的 `pack.id` 一致 |
| 抓包夹具 | 放 `fixtures/`，`crosshid build` 默认不打包 |
| 设备界面 | 放 `ui/index.html`；不想要自定义外观可声明 `[ui] mode = "generic"` |
| 兼容性 | `device.toml` 里用 `min_app` 声明所需容器版本 |

## 已有设备

| 设备 | 协议要点 |
|---|---|
| 雷柏 VT9 PRO V2（鼠标） | 本机实测接收器 `24AE:14A9`；控制管道，报告 ID 0x06，33 字节帧，无校验和；可回读 |
| 狼途 T88（键盘） | 中断端点，32 字节帧，`sum8` 校验和，`aa 55` 魔数；只写（低功耗时只回心跳） |

> **雷柏 VT9 PRO 变体说明**：当前 `rapoo.vt9pro` 包在本机实测的是 **VT9 PRO V2**
>（这只鼠标目前通过接收器 `24AE:14A9` 接入，product string `Rapoo Gaming Device`），`pack.id`/目录名保留不变以兼容已有配置与状态。
> 多个开源工具/社区记录也把 `24AE:14A9` 指向 VT9 PRO V2，但这是社区观测，**不是官方排他保证**：
> 不能确定所有 `24AE:14A9` 都只有 V2，也不能确定所有 V2（换接收器/固件/有线连接）都是 `24AE:14A9`。
> VT9 PRO 一代和其他变体**未在本机验证**；社区资料（BatteryHub `DEVICES.md`）把一代 1K 接收器记为 `24AE:185A`、4K 接收器记为 `24AE:1601`，
> 另有 `24AE:1211` 暂无文档协议的记录；这些资料有冲突/均未在本机验证，可能使用不同报表或协议。
> 当前 `match.pid` 只匹配本机已验证的 `0x14A9`。若要支持其他变体，需先抓包与真机验证，
> 再单独适配或增加变体包，不要把未验证的 PID 直接加入本包。
