// 狼途 T88 的设备界面。
//
// 这个文件属于**设备包**（devices/langtu.t88/ui/），跑在沙箱 Webview 里，
// 只能调 dev_caps / dev_listen / dev_get / dev_set / dev_action。
//
// 重要：界面**不写死任何能力名**，全部按 device.toml 的声明渲染：
//   - kind="listen"        → 顶部电量
//   - group="灯效"          → 灯效磁贴（有 choices 的展开成多块，动作类单独一块）
//   - param 有 range 无 choices → 分段按钮（亮度）
//   - 其余 action           → 快捷操作

const inv = window.__TAURI__.core.invoke;

const statusEl = document.getElementById("status");
const batteryEl = document.getElementById("battery");
const effectGrid = document.getElementById("effect-grid");
const brightnessSeg = document.getElementById("brightness-seg");
const otherRow = document.getElementById("other-row");
const brightnessSection = document.getElementById("brightness");
const othersSection = document.getElementById("others");
const effectsSection = document.getElementById("effects");

// 本程序上次选择：由 dev_caps 的 value / selected 回显（状态槽记忆，存于数据目录）
// 设备读不到真实状态，所以这里显示的是"本程序上次设置"，可能与官方驱动不一致。

function setStatus(text, bad = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("bad", bad);
}

const connEl = document.getElementById("conn");
let connectionOk = true;
function applyConnection(c) {
  connectionOk = !!(c && c.state === "connected" && c.configurable);
  if (connEl) {
    const busLabel = (b) => (b === "bluetooth" ? "蓝牙" : b === "usb" ? "USB/2.4G" : b || "未知");
    connEl.classList.toggle("bad", !connectionOk);
    if (c && c.state === "connected") {
      connEl.textContent = `已连接·${busLabel(c.bus)}`;
    } else if (c && c.state === "wrong_bus") {
      connEl.textContent = `${busLabel(c.bus)}（该模式不支持配置，请切到 USB/2.4G）`;
    } else {
      connEl.textContent = "未连接";
    }
  }
  for (const b of document.querySelectorAll("button")) {
    if (!connectionOk) b.disabled = true;
    else if (b.dataset.busy !== "1") b.disabled = false;
  }
}

function makeTile(label, active, onClick) {
  const b = document.createElement("button");
  b.className = "tile" + (active ? " active" : "");
  b.textContent = label;
  b.onclick = async () => {
    b.disabled = true;
    b.dataset.busy = "1";
    try {
      await onClick();
    } finally {
      delete b.dataset.busy;
      if (connectionOk) b.disabled = false;
    }
  };
  return b;
}

async function act(capKey, vars, label) {
  try {
    await inv("dev_action", { cap: capKey, vars: vars || {} });
    setStatus(`${label} 已发送`);
  } catch (e) {
    setStatus(`${label} 失败: ${e}`, true);
  }
}

async function boot() {
  let caps = [];
  try {
    caps = await inv("dev_caps");
  } catch (e) {
    setStatus("读取能力失败: " + e, true);
    return;
  }
  if (!caps.length) {
    setStatus("设备包没有声明能力", true);
    return;
  }

  // 设备是"可回读"还是"只写"由设备包声明，界面按它说明高亮的含义
  const noteEl = document.getElementById("effect-note");
  let devInfo = null;
  try {
    devInfo = await inv("dev_info");
  } catch (_) {
    /* 老版本后端没有这个命令，按只写处理 */
  }
  applyConnection(devInfo && devInfo.connection);
  if (window.nshConnection) window.nshConnection.onChange(applyConnection);

  if (noteEl) {
    if (devInfo && devInfo.readable) {
      noteEl.textContent = "设备可回读：高亮表示设备当前值。";
    } else {
      noteEl.innerHTML =
        "设备只写、读不到当前灯效，高亮表示<strong>本程序上次设置</strong>（或设备包默认值），可能与官方驱动不一致。";
    }
  }

  // ---- 顶部电量（listen 能力） ----
  const listenCaps = caps.filter((c) => c.kind === "listen");
  const batteryCap = listenCaps[0];
  function paintBattery(v) {
    if (v == null) {
      batteryEl.textContent = "电量 —";
      batteryEl.classList.remove("low");
      return;
    }
    batteryEl.textContent = `电量 ${v}${batteryCap.unit || ""}`;
    batteryEl.classList.toggle("low", v <= 20);
  }
  if (batteryCap) paintBattery(batteryCap.value);
  else batteryEl.style.display = "none";

  // ---- 灯效：同一 group 的能力合到一块 ----
  const groupName = caps.find((c) => c.group)?.group;
  if (!groupName) {
    effectsSection.style.display = "none";
  } else {
    const members = caps
      .filter((c) => c.group === groupName)
      .sort((a, b) => a.order - b.order);

    for (const cap of members) {
      // 有取值域 → 每个取值一块磁贴
      if (cap.choices && cap.choices.length) {
        for (const ch of cap.choices) {
          effectGrid.appendChild(
            makeTile(ch.label, cap.value === ch.value, async () => {
              const vars = {};
              vars[cap.param || "value"] = ch.value;
              await act(cap.key, vars, ch.label);
              [...effectGrid.children].forEach((el) => el.classList.remove("active"));
              setActiveByLabel(ch.label);
            })
          );
        }
        continue;
      }
      // 无参数的固定帧动作（例：静态恒亮）→ 单独一块磁贴
      if (cap.kind === "action") {
        effectGrid.appendChild(
          makeTile(cap.name, !!cap.selected, async () => {
            await act(cap.key, {}, cap.name);
            [...effectGrid.children].forEach((el) => el.classList.remove("active"));
            setActiveByLabel(cap.name);
          })
        );
      }
    }
  }

  // 关灯状态：磁贴高亮仍表示"开灯后恢复的灯效"，但压暗，避免误以为灯是亮的
  const offCap = caps.find((c) => c.key === "light_off");
  if (offCap && offCap.selected) effectGrid.classList.add("is-off");

  function setActiveByLabel(label) {
    for (const el of effectGrid.children) {
      if (el.textContent === label) el.classList.add("active");
    }
  }

  // ---- 数值区间能力（亮度） ----
  const ranged = caps.filter(
    (c) => c.params !== undefined || (c.min != null && c.max != null && !c.choices.length)
  );
  if (!ranged.length) {
    brightnessSection.style.display = "none";
  } else {
    for (const cap of ranged) {
      for (let v = cap.min; v <= cap.max; v++) {
        const b = document.createElement("button");
        b.className = "seg-btn" + (cap.value === v ? " active" : "");
        b.textContent = String(v);
        b.onclick = async () => {
          const vars = {};
          vars[cap.param || "level"] = v;
          await act(cap.key, vars, `${cap.name} ${v}`);
          [...brightnessSeg.children].forEach((el) => el.classList.remove("active"));
          b.classList.add("active");
        };
        brightnessSeg.appendChild(b);
      }
    }
  }

  // ---- 其余动作（开灯 / 关灯，按 order 排） ----
  const others = caps
    .filter((c) => c.kind === "action" && c.group !== groupName)
    .sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  if (!others.length) {
    othersSection.style.display = "none";
  } else {
    for (const cap of others) {
      const b = document.createElement("button");
      b.className = "btn" + (cap.selected ? " active" : "");
      b.textContent = cap.name;
      b.onclick = async () => {
        await act(cap.key, {}, cap.name);
        // 开/关是互斥的：点完刷新高亮
        [...otherRow.children].forEach((el) => el.classList.remove("active"));
        b.classList.add("active");
      };
      otherRow.appendChild(b);
    }
    // 恢复初始状态：把设备包 [initial.light] 发给设备（显式操作，不自动）
    const resetBtn = document.createElement("button");
    resetBtn.className = "btn";
    resetBtn.textContent = "恢复初始（静态恒亮）";
    resetBtn.title = "把设备包声明的初始状态发给键盘，并把当前状态记忆重置为它";
    resetBtn.onclick = async () => {
      resetBtn.disabled = true;
      try {
        await inv("dev_reset", { slot: "light" });
        location.reload();
      } catch (e) {
        setStatus("恢复初始失败: " + e, true);
        resetBtn.disabled = false;
      }
    };
    otherRow.appendChild(resetBtn);
  }

  // 只看"设置类"能力判断来源：listen 的实时值（电量）不算"上次设置"
  const settingCaps = caps.filter((c) => c.kind !== "listen");
  const known = settingCaps.some((c) => (c.value != null || c.selected) && !c.fromInitial);
  const initial = settingCaps.some((c) => c.fromInitial);
  setStatus(
    known
      ? `已就绪（${caps.length} 个能力）· 已回显本程序上次设置`
      : initial
        ? `已就绪（${caps.length} 个能力）· 已回显设备包默认值（尚未设置）`
        : `已就绪（${caps.length} 个能力）· 还没有设置记录（设备只写）`
  );
  applyConnection((window.nshConnection && window.nshConnection.current) || (devInfo && devInfo.connection));

  // ---- 电量轮询 ----
  if (batteryCap) {
    setInterval(async () => {
      try {
        const vals = await inv("dev_listen");
        paintBattery(vals[batteryCap.key]);
      } catch (_) {
        /* 静默 */
      }
    }, 2000);
  }
}

boot().then(() => {
  // 自检钩子（正常使用不触发）：?selftest=1 时自动点第一个灯效磁贴，
  // 用来在无人值守环境下验证 dev_action 链路是否打通。
  if (new URLSearchParams(location.search).get("selftest") === "1") {
    setTimeout(() => {
      const first = effectGrid.children[0];
      if (first) {
        first.click();
        setStatus("自检：已点击「" + first.textContent + "」");
      }
    }, 1200);
  }
});
