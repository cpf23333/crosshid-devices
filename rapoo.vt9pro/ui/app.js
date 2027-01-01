// 雷柏 VT9 PRO V2 的设备界面。
//
// 与 T88 的界面共用同一套渲染思路：**不写死任何能力名**。
//   - kind="listen"                → 顶部电量
//   - 带 labels 的能力             → 磁贴（DPI 档位）
//   - kind="action"/write 且有 frame → 快捷按钮
//
// 与 T88 的区别：雷柏是**可回读**设备，所以档位高亮来自设备应答（dev_get），
// 不是"上次选择"。

const inv = window.__TAURI__.core.invoke;

const statusEl = document.getElementById("status");
const batteryEl = document.getElementById("battery");
const dpiGrid = document.getElementById("dpi-grid");
const dpiCurrent = document.getElementById("dpi-current");
const otherRow = document.getElementById("other-row");
const otherSec = document.getElementById("other-sec");

function setStatus(t, bad = false) {
  statusEl.textContent = t;
  statusEl.classList.toggle("bad", bad);
}

let connectionOk = true;
function applyConnectionUI() {
  for (const b of document.querySelectorAll("button")) {
    if (!connectionOk) b.disabled = true;
    else if (b.dataset.busy !== "1") b.disabled = false;
  }
}
function handleConnection(c) {
  const ok = !!(c && c.state === "connected" && c.configurable);
  const changed = ok !== connectionOk;
  connectionOk = ok;
  applyConnectionUI();
  if (!ok) {
    setStatus(
      c && c.state === "wrong_bus"
        ? "当前连接方式不支持配置，请切换到设备包支持的连接模式"
        : "设备未连接，请检查连接",
      true
    );
  } else if (changed) {
    setStatus("设备已重新连接");
  }
}
if (window.nshConnection) window.nshConnection.onChange(handleConnection);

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

  // ---- 电量（listen） ----
  const listenCaps = caps.filter((c) => c.kind === "listen");
  // Never rely on capability ordering: charging also has labels after v0.2.0.
  const batteryCap =
    listenCaps.find((c) => c.unit === "%") ||
    listenCaps.find((c) => !(c.choices && c.choices.length)) ||
    listenCaps[0];
  const chargingCap = listenCaps.find(
    (c) => c !== batteryCap && c.choices && c.choices.length
  );
  function chargeLabel(v) {
    if (!chargingCap || v == null) return "";
    const hit = chargingCap.choices.find((x) => Number(x.value) === Number(v));
    return hit ? hit.label : String(v);
  }
  let batteryValue = batteryCap ? batteryCap.value : null;
  let chargingValue = chargingCap ? chargingCap.value : null;
  function renderBattery() {
    if (!batteryCap) {
      batteryEl.style.display = "none";
      return;
    }
    let text =
      batteryValue == null
        ? "电量 —"
        : `电量 ${batteryValue}${batteryCap.unit || ""}`;
    if (chargingCap) {
      const label = chargeLabel(chargingValue);
      if (label) text += ` · ${label}`;
    }
    batteryEl.textContent = text;
    batteryEl.classList.toggle(
      "low",
      batteryValue != null && batteryValue <= 20
    );
  }
  function paintBattery(v) {
    batteryValue = v;
    renderBattery();
  }
  function paintCharging(v) {
    chargingValue = v;
    renderBattery();
  }
  renderBattery();

  // ---- 带 labels 的能力 → 磁贴（DPI 档位） ----
  const labeled = caps.find(
    (c) => c.kind !== "listen" && c.choices && c.choices.length
  );
  if (labeled) {
    const labelOf = (v) => {
      const hit = labeled.choices.find((x) => Number(x.value) === Number(v));
      return hit ? hit.label : String(v);
    };

    for (const ch of labeled.choices) {
      const b = document.createElement("button");
      b.className = "tile";
      b.dataset.value = ch.value;
      b.innerHTML = `<span class="v">${ch.label}</span><span class="u">DPI</span>`;
      b.onclick = async () => {
        b.disabled = true;
        b.dataset.busy = "1";
        try {
          const got = await inv("dev_set", { cap: labeled.key, value: ch.value });
          paintCurrent(got);
          setStatus(`已切到 ${labelOf(got)} DPI`);
        } catch (e) {
          setStatus("切换失败: " + e, true);
        } finally {
          delete b.dataset.busy;
          if (connectionOk) b.disabled = false;
        }
      };
      dpiGrid.appendChild(b);
    }

    function paintCurrent(v) {
      if (v == null || v < 0) {
        dpiCurrent.textContent = "—";
        return;
      }
      dpiCurrent.textContent = `${labelOf(v)} DPI`;
      for (const el of dpiGrid.children) {
        el.classList.toggle("active", Number(el.dataset.value) === Number(v));
      }
    }
    paintCurrent(labeled.value);

    // 可回读设备：定期刷新真实档位
    setInterval(async () => {
      try {
        const v = await inv("dev_get", { cap: labeled.key });
        paintCurrent(v);
      } catch (_) {
        /* 设备可能休眠，忽略 */
      }
    }, 3000);
  } else {
    document.getElementById("dpi-sec").style.display = "none";
  }

  // ---- 快捷操作 ----
  const others = caps.filter(
    (c) => c !== labeled && c.kind !== "listen" && !(c.choices && c.choices.length)
  );
  if (!others.length) {
    otherSec.style.display = "none";
  } else {
    for (const cap of others) {
      const b = document.createElement("button");
      b.className = "btn";
      b.textContent = cap.name;
      b.onclick = async () => {
        try {
          // 有 param 的能力需要参数；无参数的直接执行
          const vars = {};
          if (cap.param) {
            setStatus(`${cap.name} 需要参数，请在容器主界面设置`);
            return;
          }
          await inv("dev_action", { cap: cap.key, vars });
          setStatus(`${cap.name} 已执行`);
        } catch (e) {
          setStatus(`${cap.name} 失败: ${e}`, true);
        }
      };
      otherRow.appendChild(b);
    }
  }

  setStatus(`已就绪（${caps.length} 个能力）`);
  if (!connectionOk) setStatus("设备未连接，请检查连接", true);
  applyConnectionUI();

  // ---- 电量轮询 ----
  if (batteryCap) {
    setInterval(async () => {
      try {
        const vals = await inv("dev_listen");
        paintBattery(vals[batteryCap.key]);
        if (chargingCap) paintCharging(vals[chargingCap.key]);
      } catch (_) {}
    }, 2000);
  }
}

boot();
