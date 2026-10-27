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

// 本程序上次选择（设备只写，读不到真实状态）
const lastPick = { effect: null, level: null };

function setStatus(text, bad = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("bad", bad);
}

function makeTile(label, active, onClick) {
  const b = document.createElement("button");
  b.className = "tile" + (active ? " active" : "");
  b.textContent = label;
  b.onclick = async () => {
    b.disabled = true;
    try {
      await onClick();
    } finally {
      b.disabled = false;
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
            makeTile(ch.label, lastPick.effect === ch.value, async () => {
              const vars = {};
              vars[cap.param || "value"] = ch.value;
              await act(cap.key, vars, ch.label);
              lastPick.effect = ch.value;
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
          makeTile(cap.name, false, async () => {
            await act(cap.key, {}, cap.name);
            [...effectGrid.children].forEach((el) => el.classList.remove("active"));
            setActiveByLabel(cap.name);
          })
        );
      }
    }
  }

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
        b.className = "seg-btn";
        b.textContent = String(v);
        b.onclick = async () => {
          const vars = {};
          vars[cap.param || "level"] = v;
          await act(cap.key, vars, `${cap.name} ${v}`);
          lastPick.level = v;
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
      b.className = "btn";
      b.textContent = cap.name;
      b.onclick = () => act(cap.key, {}, cap.name);
      otherRow.appendChild(b);
    }
  }

  setStatus(`已就绪（${caps.length} 个能力）`);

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
