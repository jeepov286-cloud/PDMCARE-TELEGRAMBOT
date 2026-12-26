(() => {
  const state = {
    user: null,
    targets: [],
    bots: [],
    users: [],
    templates: [],
    settings: {},
    selectedFiles: [],
    selectedTargetIds: new Set(),
    activeBroadcastPollTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, type = "info") {
    const box = document.createElement("div");
    box.className = `toast ${type}`;
    box.textContent = message;
    $("toastContainer").appendChild(box);
    setTimeout(() => box.remove(), 4200);
  }

  async function api(url, options = {}) {
    const opts = { credentials: "same-origin", ...options };
    if (opts.body && !(opts.body instanceof FormData) && !opts.headers) {
      opts.headers = { "Content-Type": "application/json" };
    }
    const res = await fetch(url, opts);
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok || data.ok === false) {
      const errMsg = data.error || `Request failed (${res.status})`;
      throw new Error(errMsg);
    }
    return data;
  }

  function formatDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  }

  function statusBadge(status) {
    const map = {
      completed: "badge-green",
      sent: "badge-green",
      sending: "badge-blue",
      queued: "badge-blue",
      scheduled: "badge-purple",
      partial: "badge-warn",
      pending: "badge-warn",
      failed: "badge-red",
    };
    return `<span class="badge ${map[status] || "badge-blue"}">${escapeHtml(status)}</span>`;
  }

  // -------------------- Auth --------------------

  async function checkSession() {
    try {
      const res = await api("/api/auth/me");
      enterApp(res.user);
    } catch {
      showAuth();
    }
  }

  function showAuth() {
    state.user = null;
    stopPollTimer();
    $("authView").classList.remove("hidden");
    $("appView").classList.add("hidden");
  }

  async function enterApp(user) {
    state.user = user;
    $("authView").classList.add("hidden");
    $("appView").classList.remove("hidden");

    $("userAvatar").textContent = (user.display_name || user.username || "U")[0];
    $("sidebarUserName").textContent = user.display_name || user.username;
    $("sidebarUserRole").textContent = user.role === "admin" ? "Admin (អ្នកគ្រប់គ្រង)" : "Member (អ្នកប្រើប្រាស់)";

    $("myDisplayName").value = user.display_name || "";
    $("myTelegramId").value = user.telegram_user_id || "";
    $("myNewPassword").value = "";
    $("adminAddUserCard").classList.toggle("hidden", user.role !== "admin");

    await refreshAllData();
  }

  function setupAuthEvents() {
    $("tabLoginBtn").addEventListener("click", () => {
      $("tabLoginBtn").classList.add("active");
      $("tabRegisterBtn").classList.remove("active");
      $("loginForm").classList.remove("hidden");
      $("registerForm").classList.add("hidden");
    });

    $("tabRegisterBtn").addEventListener("click", () => {
      $("tabRegisterBtn").classList.add("active");
      $("tabLoginBtn").classList.remove("active");
      $("registerForm").classList.remove("hidden");
      $("loginForm").classList.add("hidden");
    });

    $("fillAdminBtn").addEventListener("click", () => {
      $("loginUsername").value = "admin";
      $("loginPassword").value = "admin123";
    });

    $("fillStaffBtn").addEventListener("click", () => {
      $("loginUsername").value = "staff";
      $("loginPassword").value = "staff123";
    });

    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({
            username: $("loginUsername").value.trim(),
            password: $("loginPassword").value,
          }),
        });
        showToast("ចូលប្រព័ន្ធបានជោគជ័យ!", "success");
        await enterApp(res.user);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("registerForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({
            username: $("regUsername").value.trim(),
            display_name: $("regDisplayName").value.trim(),
            password: $("regPassword").value,
            telegram_user_id: $("regTelegramId").value.trim(),
          }),
        });
        showToast("បង្កើតគណនី និងចូលប្រព័ន្ធបានជោគជ័យ!", "success");
        await enterApp(res.user);
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("logoutBtn").addEventListener("click", async () => {
      try {
        await api("/api/auth/logout", { method: "POST" });
      } catch {
        // ignore
      }
      showAuth();
      showToast("បានចាកចេញពីគណនី", "info");
    });
  }

  // -------------------- Navigation --------------------

  function setupNavigation() {
    const titles = {
      broadcast: ["ផ្ញើរូបភាពទៅច្រើន Telegram Group / Channel", "បង្ហោះរូបភាពតែម្តង ហើយឱ្យ Smart Bot ចែកចាយដោយសុវត្ថិភាព"],
      targets: ["គ្រប់គ្រង Telegram Group & Channel", "បន្ថែម កែសម្រួល និងផ្ទៀងផ្ទាត់គោលដៅផ្ញើ"],
      smartbot: ["Smart Bot ជំនួយការ និង Bot Token", "ភ្ជាប់ Bot Token, កំណត់ Delay/Retry និងមើល Logs"],
      history: ["ប្រវត្តិការផ្ញើ (Multi-User Audit History)", "តាមដានថាតើ User ណាផ្ញើទៅណាខ្លះ និងលទ្ធផលជាក់ស្តែង"],
      users: ["អ្នកប្រើប្រាស់ច្រើននាក់ (Multi-User)", "គ្រប់គ្រងគណនីចាប់ពី ២ នាក់ឡើងទៅ និងភ្ជាប់ Telegram ID"],
    };

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        $(`tab-${tab}`).classList.add("active");
        $("pageTitle").textContent = titles[tab][0];
        $("pageSubtitle").textContent = titles[tab][1];

        if (tab === "history") await loadHistory();
        if (tab === "smartbot") await loadSmartData();
        if (tab === "users") await loadUsers();
      });
    });
  }

  // -------------------- Data Loaders --------------------

  async function refreshAllData() {
    await Promise.all([loadTargets(), loadBots(), loadSmartData(), loadUsers(), loadHistory()]);
    // Auto switch mode to live if user has an active bot
    const hasActiveBot = state.bots.some((b) => b.is_active);
    if (hasActiveBot) {
      $("broadcastModeSelect").value = "live";
    }
  }

  async function loadTargets() {
    const res = await api("/api/targets");
    state.targets = res.targets || [];
    if (state.selectedTargetIds.size === 0) {
      state.targets.filter((t) => t.is_active).forEach((t) => state.selectedTargetIds.add(t.id));
    }
    renderTargetFilters();
    renderTargetChecklist();
    renderTargetsManageList();
  }

  async function loadBots() {
    const res = await api("/api/bots");
    state.bots = res.bots || [];
    renderBotSelector();
    renderBotsManageList();
  }

  async function loadSmartData() {
    const res = await api("/api/smart/templates");
    state.templates = res.templates || [];
    state.settings = res.settings || {};

    const sel = $("templateSelect");
    const currentVal = sel.value;
    sel.innerHTML = '<option value="">-- ជ្រើសរើសគំរូ Caption --</option>';
    state.templates.forEach((tpl) => {
      const opt = document.createElement("option");
      opt.value = tpl.id;
      opt.textContent = tpl.label;
      sel.appendChild(opt);
    });
    sel.value = currentVal;

    $("delaySecondsInput").value = state.settings.default_delay_seconds || "1.5";
    $("maxRetriesInput").value = state.settings.default_max_retries || "2";
    $("settingDelay").value = state.settings.default_delay_seconds || "1.5";
    $("settingRetries").value = state.settings.default_max_retries || "2";
    $("settingSignature").value = state.settings.signature_text || "";
    $("settingAutoSig").checked = state.settings.auto_signature === "true";
    $("settingRemoteBot").checked = state.settings.allow_remote_bot_broadcast !== "false";

    const logsBox = $("smartLogsList");
    const logs = res.logs || [];
    if (!logs.length) {
      logsBox.innerHTML = '<div class="muted">មិនទាន់មាន Activity Logs ទេ។</div>';
    } else {
      logsBox.innerHTML = logs
        .map(
          (l) => `
          <div class="log-row ${escapeHtml(l.level)}">
            <div><strong>[${escapeHtml(l.source.toUpperCase())}]</strong> ${escapeHtml(l.message)}</div>
            <div class="muted small-text">${escapeHtml(formatDate(l.created_at))}</div>
          </div>`
        )
        .join("");
    }
  }

  async function loadUsers() {
    const res = await api("/api/users");
    state.users = res.users || [];
    $("usersCountBadge").textContent = `${state.users.length} Users`;

    // Populate history user filter
    const hf = $("historyUserFilter");
    const prev = hf.value;
    hf.innerHTML = '<option value="">គ្រប់ User ទាំងអស់</option>';
    state.users.forEach((u) => {
      const opt = document.createElement("option");
      opt.value = String(u.id);
      opt.textContent = `${u.display_name} (@${u.username})`;
      hf.appendChild(opt);
    });
    hf.value = prev;

    const isAdmin = state.user?.role === "admin";
    const box = $("usersList");
    box.innerHTML = state.users
      .map((u) => {
        const isSelf = u.id === state.user?.id;
        return `
        <div class="list-card">
          <div class="list-card-main">
            <div class="list-card-title">
              ${escapeHtml(u.display_name)} <span class="muted">(@${escapeHtml(u.username)})</span>
              <span class="badge ${u.role === "admin" ? "badge-purple" : "badge-blue"}">${escapeHtml(u.role)}</span>
              ${u.is_active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-red">Disabled</span>'}
            </div>
            <div class="list-card-sub">
              Telegram ID: ${u.telegram_user_id ? `<code>${escapeHtml(u.telegram_user_id)}</code>` : "មិនទាន់ភ្ជាប់"}
              • ចូលរួម៖ ${escapeHtml(formatDate(u.created_at))}
            </div>
          </div>
          ${
            isAdmin && !isSelf
              ? `<div class="list-card-actions">
                  <button class="btn btn-ghost btn-sm" onclick="window.__tsbToggleUserRole(${u.id}, '${u.role === "admin" ? "member" : "admin"}')">
                    ${u.role === "admin" ? "ប្តូរជា Member" : "ដំឡើងជា Admin"}
                  </button>
                  <button class="btn btn-ghost btn-sm" onclick="window.__tsbToggleUserActive(${u.id}, ${!u.is_active})">
                    ${u.is_active ? "បិទ" : "បើក"}
                  </button>
                  <button class="btn btn-danger btn-sm" onclick="window.__tsbDeleteUser(${u.id})">លុប</button>
                </div>`
              : ""
          }
        </div>`;
      })
      .join("");
  }

  async function loadHistory() {
    const uid = $("historyUserFilter").value;
    const status = $("historyStatusFilter").value;
    const params = new URLSearchParams();
    if (uid) params.set("user_id", uid);
    if (status) params.set("status", status);
    const qs = params.toString() ? `?${params.toString()}` : "";

    const res = await api(`/api/broadcasts${qs}`);
    const stats = res.stats || {};
    $("topbarStats").innerHTML = `
      <div class="stat-chip">👥 Users: <strong>${stats.active_users ?? 0}</strong></div>
      <div class="stat-chip">📢 Targets: <strong>${stats.active_targets ?? 0}</strong></div>
      <div class="stat-chip">✅ Sent: <strong>${stats.total_sent ?? 0}</strong></div>
    `;

    const list = res.broadcasts || [];
    const container = $("historyList");
    if (!list.length) {
      container.innerHTML = '<div class="muted">មិនទាន់មានប្រវត្តិផ្ញើរូបភាពទេ។</div>';
      return;
    }

    container.innerHTML = list
      .map((b) => {
        const thumbs = (b.images || [])
          .map((img) => `<img src="/uploads/${encodeURIComponent(img)}" alt="uploaded" />`)
          .join("");
        const itemBadges = (b.items || [])
          .map((it) => {
            const cls =
              it.status === "sent"
                ? "badge-green"
                : it.status === "failed"
                ? "badge-red"
                : "badge-warn";
            const tip = it.error_message ? ` title="${escapeHtml(it.error_message)}"` : "";
            return `<span class="badge ${cls}"${tip}>${escapeHtml(it.target_name)}: ${escapeHtml(it.status)}</span>`;
          })
          .join("");

        return `
        <div class="history-card">
          <div class="history-top">
            <div>
              <div>
                <strong>Broadcast #${b.id}</strong>
                ${statusBadge(b.status)}
                <span class="badge ${b.mode === "live" ? "badge-green" : "badge-warn"}">${escapeHtml(b.mode.toUpperCase())}</span>
              </div>
              <div class="muted small-text" style="margin-top:4px;">
                👤 ផ្ញើដោយ៖ <strong>${escapeHtml(b.sender_name)}</strong> •
                🤖 Bot: ${escapeHtml(b.bot_name)} •
                📊 ${b.sent_count}/${b.total_targets} ជោគជ័យ (${b.failed_count} បរាជ័យ) •
                🕒 ${escapeHtml(formatDate(b.created_at))}
              </div>
            </div>
            <div class="list-card-actions">
              ${
                b.status === "scheduled"
                  ? `<button class="btn btn-primary btn-sm" onclick="window.__tsbSendNow(${b.id})">🚀 ផ្ញើឥឡូវនេះ</button>`
                  : ""
              }
              ${
                b.failed_count > 0
                  ? `<button class="btn btn-secondary btn-sm" onclick="window.__tsbRetryFailed(${b.id})">↻ ផ្ញើឡើងវិញ (Failed)</button>`
                  : ""
              }
            </div>
          </div>
          ${b.caption ? `<div style="margin-top:8px;white-space:pre-wrap;font-size:0.9rem;">${escapeHtml(b.caption)}</div>` : ""}
          ${thumbs ? `<div class="history-thumbs">${thumbs}</div>` : ""}
          <div class="history-items-grid">${itemBadges}</div>
        </div>`;
      })
      .join("");
  }

  // -------------------- Composer & Upload --------------------

  function setupComposer() {
    const dropZone = $("dropZone");
    const fileInput = $("imageInput");

    dropZone.addEventListener("click", () => fileInput.click());
    dropZone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropZone.classList.add("dragover");
    });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
    dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropZone.classList.remove("dragover");
      addSelectedFiles(e.dataTransfer.files);
    });
    fileInput.addEventListener("change", () => {
      addSelectedFiles(fileInput.files);
      fileInput.value = "";
    });

    $("templateSelect").addEventListener("change", (e) => {
      const tpl = state.templates.find((t) => t.id === e.target.value);
      if (tpl) {
        $("captionInput").value = tpl.caption;
      }
    });

    $("smartSuggestBtn").addEventListener("click", async () => {
      try {
        const res = await api("/api/smart/suggest", {
          method: "POST",
          body: JSON.stringify({
            topic: $("smartTopicInput").value,
            tone: $("smartToneSelect").value,
          }),
        });
        $("captionInput").value = res.caption;
        showToast("Smart Bot បានបង្កើត Caption រួចរាល់!", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.querySelectorAll(".chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ta = $("captionInput");
        const tag = btn.dataset.tag;
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? ta.value.length;
        ta.value = ta.value.slice(0, start) + tag + ta.value.slice(end);
        ta.focus();
      });
    });

    $("targetSearchInput").addEventListener("input", renderTargetChecklist);
    $("targetTypeFilter").addEventListener("change", renderTargetChecklist);
    $("targetCatFilter").addEventListener("change", renderTargetChecklist);

    $("selectAllTargetsBtn").addEventListener("click", () => {
      getFilteredTargets().forEach((t) => state.selectedTargetIds.add(t.id));
      renderTargetChecklist();
    });

    $("clearTargetsBtn").addEventListener("click", () => {
      state.selectedTargetIds.clear();
      renderTargetChecklist();
    });

    $("sendBroadcastBtn").addEventListener("click", submitBroadcast);
    $("clearScheduleBtn").addEventListener("click", () => {
      $("scheduleAtInput").value = "";
    });
  }

  function addSelectedFiles(fileList) {
    const incoming = Array.from(fileList || []);
    for (const file of incoming) {
      if (state.selectedFiles.length >= 10) {
        showToast("អាចបង្ហោះបានច្រើនបំផុត ១០ រូបភាពក្នុងម្តង", "warn");
        break;
      }
      if (!file.type.startsWith("image/")) {
        showToast(`ឯកសារ ${file.name} មិនមែនជារូបភាពទេ`, "warn");
        continue;
      }
      state.selectedFiles.push(file);
    }
    renderImagePreviews();
  }

  function renderImagePreviews() {
    const grid = $("imagePreviewGrid");
    grid.innerHTML = "";
    state.selectedFiles.forEach((file, idx) => {
      const wrap = document.createElement("div");
      wrap.className = "preview-item";
      const img = document.createElement("img");
      img.src = URL.createObjectURL(file);
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "preview-remove";
      rm.textContent = "✕";
      rm.onclick = () => {
        state.selectedFiles.splice(idx, 1);
        renderImagePreviews();
      };
      wrap.appendChild(img);
      wrap.appendChild(rm);
      grid.appendChild(wrap);
    });
  }

  function renderTargetFilters() {
    const cats = Array.from(new Set(state.targets.map((t) => t.category || "General"))).sort();
    const sel = $("targetCatFilter");
    const prev = sel.value;
    sel.innerHTML = '<option value="all">គ្រប់ប្រភេទ</option>';
    cats.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      sel.appendChild(opt);
    });
    if (cats.includes(prev)) sel.value = prev;
  }

  function getFilteredTargets() {
    const q = $("targetSearchInput").value.trim().toLowerCase();
    const tType = $("targetTypeFilter").value;
    const cat = $("targetCatFilter").value;

    return state.targets.filter((t) => {
      if (!t.is_active) return false;
      if (tType !== "all" && t.target_type !== tType) return false;
      if (cat !== "all" && t.category !== cat) return false;
      if (q && !t.name.toLowerCase().includes(q) && !t.chat_id.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderTargetChecklist() {
    const list = getFilteredTargets();
    const box = $("targetChecklist");
    if (!list.length) {
      box.innerHTML = '<div class="muted small-text">មិនមាន Group/Channel សកម្មទេ។ សូមបន្ថែមក្នុងផ្ទាំង Group &amp; Channel។</div>';
    } else {
      box.innerHTML = list
        .map((t) => {
          const checked = state.selectedTargetIds.has(t.id) ? "checked" : "";
          return `
          <label class="target-check-item">
            <input type="checkbox" data-tid="${t.id}" ${checked} />
            <div class="target-check-meta">
              <div class="target-check-name">${escapeHtml(t.name)}</div>
              <div class="target-check-sub"><code>${escapeHtml(t.chat_id)}</code> • ${escapeHtml(t.category)}</div>
            </div>
            <span class="badge ${t.target_type === "channel" ? "badge-purple" : "badge-blue"}">${escapeHtml(t.target_type)}</span>
          </label>`;
        })
        .join("");

      box.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener("change", () => {
          const tid = Number(cb.dataset.tid);
          if (cb.checked) state.selectedTargetIds.add(tid);
          else state.selectedTargetIds.delete(tid);
          updateSelectedCountBadge();
        });
      });
    }
    updateSelectedCountBadge();
  }

  function updateSelectedCountBadge() {
    $("selectedCountBadge").textContent = `${state.selectedTargetIds.size} បានជ្រើស`;
  }

  function renderBotSelector() {
    const sel = $("broadcastBotSelect");
    const prev = sel.value;
    sel.innerHTML = '<option value="">Default Active Bot</option>';
    state.bots
      .filter((b) => b.is_active)
      .forEach((b) => {
        const opt = document.createElement("option");
        opt.value = String(b.id);
        opt.textContent = `${b.name}${b.bot_username ? ` (@${b.bot_username})` : ""}`;
        sel.appendChild(opt);
      });
    sel.value = prev;
  }

  async function submitBroadcast() {
    const targetIds = Array.from(state.selectedTargetIds);
    const caption = $("captionInput").value.trim();
    if (!state.selectedFiles.length && !caption) {
      showToast("សូមជ្រើសរើសរូបភាព ឬសរសេរ Caption ជាមុនសិន", "warn");
      return;
    }
    if (!targetIds.length) {
      showToast("សូមជ្រើសរើសយ៉ាងតិច ១ Group ឬ Channel", "warn");
      return;
    }

    const fd = new FormData();
    state.selectedFiles.forEach((file) => fd.append("images", file));
    fd.append("target_ids", JSON.stringify(targetIds));
    fd.append("caption", caption);
    fd.append("button_text", $("buttonTextInput").value.trim());
    fd.append("button_url", $("buttonUrlInput").value.trim());
    fd.append("mode", $("broadcastModeSelect").value);
    fd.append("bot_id", $("broadcastBotSelect").value);
    fd.append("delay_seconds", $("delaySecondsInput").value);
    fd.append("max_retries", $("maxRetriesInput").value);
    const schedRaw = $("scheduleAtInput").value.trim();
    let schedIso = "";
    if (schedRaw) {
      const parsedDate = new Date(schedRaw);
      schedIso = Number.isNaN(parsedDate.getTime()) ? schedRaw : parsedDate.toISOString();
    }
    fd.append("scheduled_at", schedIso);

    const btn = $("sendBroadcastBtn");
    btn.disabled = true;
    try {
      const res = await api("/api/broadcasts", { method: "POST", body: fd });
      const b = res.broadcast;
      showToast(
        b.status === "scheduled"
          ? `Smart Bot បានកំណត់ម៉ោងផ្ញើ #${b.id} រួចរាល់!`
          : `កំពុងផ្ញើរូបភាពទៅ ${b.total_targets} គោលដៅ!`,
        "success"
      );
      state.selectedFiles = [];
      renderImagePreviews();
      $("scheduleAtInput").value = "";
      renderLiveProgress(b);
      startPollTimer(b.id);
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  }

  function stopPollTimer() {
    if (state.activeBroadcastPollTimer) {
      clearInterval(state.activeBroadcastPollTimer);
      state.activeBroadcastPollTimer = null;
    }
  }

  function startPollTimer(broadcastId) {
    stopPollTimer();
    state.activeBroadcastPollTimer = setInterval(async () => {
      try {
        const res = await api(`/api/broadcasts/${broadcastId}`);
        const b = res.broadcast;
        renderLiveProgress(b);
        if (["completed", "partial", "failed"].includes(b.status)) {
          stopPollTimer();
          loadHistory();
          loadSmartData();
        }
      } catch {
        stopPollTimer();
      }
    }, 850);
  }

  function renderLiveProgress(b) {
    $("liveProgressCard").classList.remove("hidden");
    const done = (b.sent_count || 0) + (b.failed_count || 0);
    const total = Math.max(1, b.total_targets || 1);
    const pct = Math.round((done / total) * 100);

    $("liveProgressBar").style.width = `${pct}%`;
    const badge = $("liveStatusBadge");
    badge.className = `badge ${
      b.status === "completed"
        ? "badge-green"
        : b.status === "failed"
        ? "badge-red"
        : b.status === "scheduled"
        ? "badge-purple"
        : "badge-blue"
    }`;
    badge.textContent = b.status;

    const sendNowBtn = $("liveSendNowBtn");
    if (b.status === "scheduled") {
      sendNowBtn.classList.remove("hidden");
      sendNowBtn.onclick = () => window.__tsbSendNow(b.id);
    } else {
      sendNowBtn.classList.add("hidden");
      sendNowBtn.onclick = null;
    }

    const schedNote =
      b.status === "scheduled" && b.scheduled_at
        ? ` • ⏰ កំណត់ម៉ោងផ្ញើ៖ ${formatDate(b.scheduled_at)} (ចុច "ផ្ញើឥឡូវនេះ" បើចង់ផ្ញើភ្លាម)`
        : "";
    $("liveProgressSummary").textContent = `Broadcast #${b.id} • ជោគជ័យ ${b.sent_count}/${b.total_targets} • បរាជ័យ ${b.failed_count} (${pct}%)${schedNote}`;
    $("liveItemsList").innerHTML = (b.items || [])
      .map(
        (it) => `
        <div class="live-item-row">
          <div>
            <strong>${escapeHtml(it.target_name)}</strong>
            ${it.error_message ? `<div class="muted small-text">${escapeHtml(it.error_message)}</div>` : ""}
          </div>
          ${statusBadge(it.status)}
        </div>`
      )
      .join("");
  }

  // -------------------- Targets Management --------------------

  function setupTargetsEvents() {
    $("addTargetForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/targets", {
          method: "POST",
          body: JSON.stringify({
            name: $("newTargetName").value.trim(),
            chat_id: $("newTargetChatId").value.trim(),
            target_type: $("newTargetType").value,
            category: $("newTargetCategory").value.trim() || "General",
          }),
        });
        $("newTargetName").value = "";
        $("newTargetChatId").value = "";
        showToast("បានបន្ថែម Group/Channel ថ្មី!", "success");
        await loadTargets();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("bulkImportBtn").addEventListener("click", async () => {
      try {
        const res = await api("/api/targets/bulk", {
          method: "POST",
          body: JSON.stringify({ lines: $("bulkTargetsInput").value }),
        });
        $("bulkTargetsInput").value = "";
        showToast(`នាំចូលបាន ${res.added} គោលដៅ!`, "success");
        await loadTargets();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  function renderTargetsManageList() {
    $("targetsTotalBadge").textContent = String(state.targets.length);
    const box = $("targetsManageList");
    if (!state.targets.length) {
      box.innerHTML = '<div class="muted">មិនទាន់មានគោលដៅទេ។</div>';
      return;
    }
    box.innerHTML = state.targets
      .map(
        (t) => `
        <div class="list-card">
          <div class="list-card-main">
            <div class="list-card-title">
              ${escapeHtml(t.name)}
              <span class="badge ${t.target_type === "channel" ? "badge-purple" : "badge-blue"}">${escapeHtml(t.target_type)}</span>
              ${t.is_active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-red">Paused</span>'}
            </div>
            <div class="list-card-sub">
              <code>${escapeHtml(t.chat_id)}</code> • ប្រភេទ៖ ${escapeHtml(t.category)} • ដោយ៖ ${escapeHtml(t.creator_name)}
            </div>
          </div>
          <div class="list-card-actions">
            <button class="btn btn-ghost btn-sm" onclick="window.__tsbVerifyTarget(${t.id})">Verify</button>
            <button class="btn btn-ghost btn-sm" onclick="window.__tsbToggleTarget(${t.id}, ${!t.is_active})">${t.is_active ? "បិទ" : "បើក"}</button>
            <button class="btn btn-danger btn-sm" onclick="window.__tsbDeleteTarget(${t.id})">លុប</button>
          </div>
        </div>`
      )
      .join("");
  }

  // -------------------- Smart Bot & Bots --------------------

  function setupSmartBotEvents() {
    $("addBotForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/bots", {
          method: "POST",
          body: JSON.stringify({
            name: $("newBotName").value.trim(),
            token: $("newBotToken").value.trim(),
            polling_enabled: $("newBotPolling").checked,
          }),
        });
        $("newBotName").value = "";
        $("newBotToken").value = "";
        showToast("ភ្ជាប់ Telegram Bot បានជោគជ័យ!", "success");
        await loadBots();
        await loadSmartData();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("smartSettingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/smart/settings", {
          method: "PUT",
          body: JSON.stringify({
            default_delay_seconds: $("settingDelay").value,
            default_max_retries: $("settingRetries").value,
            signature_text: $("settingSignature").value,
            auto_signature: $("settingAutoSig").checked ? "true" : "false",
            allow_remote_bot_broadcast: $("settingRemoteBot").checked ? "true" : "false",
          }),
        });
        showToast("បានរក្សាទុកការកំណត់ Smart Bot!", "success");
        await loadSmartData();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("refreshLogsBtn").addEventListener("click", loadSmartData);
  }

  function renderBotsManageList() {
    const box = $("botsList");
    if (!state.bots.length) {
      box.innerHTML = '<div class="muted small-text">មិនទាន់មាន Telegram Bot Token ទេ (កំពុងប្រើ Demo Mode)។</div>';
      return;
    }
    box.innerHTML = state.bots
      .map(
        (b) => `
        <div class="list-card">
          <div class="list-card-main">
            <div class="list-card-title">
              🤖 ${escapeHtml(b.name)} ${b.bot_username ? `<span class="muted">(@${escapeHtml(b.bot_username)})</span>` : ""}
              ${b.polling_enabled ? '<span class="badge badge-green">Polling ON</span>' : '<span class="badge badge-warn">Polling OFF</span>'}
            </div>
            <div class="list-card-sub">Token: <code>${escapeHtml(b.token_masked)}</code></div>
          </div>
          <div class="list-card-actions">
            <button class="btn btn-ghost btn-sm" onclick="window.__tsbTestBot(${b.id})">Test</button>
            <button class="btn btn-ghost btn-sm" onclick="window.__tsbToggleBotPolling(${b.id}, ${!b.polling_enabled})">
              ${b.polling_enabled ? "បិទ Polling" : "បើក Polling"}
            </button>
            <button class="btn btn-danger btn-sm" onclick="window.__tsbDeleteBot(${b.id})">លុប</button>
          </div>
        </div>`
      )
      .join("");
  }

  // -------------------- History & Users Events --------------------

  function setupHistoryAndUsersEvents() {
    $("historyUserFilter").addEventListener("change", loadHistory);
    $("historyStatusFilter").addEventListener("change", loadHistory);
    $("refreshHistoryBtn").addEventListener("click", loadHistory);

    $("myProfileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/auth/password", {
          method: "POST",
          body: JSON.stringify({
            display_name: $("myDisplayName").value.trim(),
            telegram_user_id: $("myTelegramId").value.trim(),
            new_password: $("myNewPassword").value,
          }),
        });
        state.user = res.user;
        $("sidebarUserName").textContent = res.user.display_name;
        $("myNewPassword").value = "";
        showToast("បានធ្វើបច្ចុប្បន្នភាពគណនី!", "success");
        await loadUsers();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    $("adminCreateUserForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api("/api/users", {
          method: "POST",
          body: JSON.stringify({
            username: $("addUserUsername").value.trim(),
            display_name: $("addUserDisplay").value.trim(),
            password: $("addUserPassword").value,
            role: $("addUserRole").value,
            telegram_user_id: $("addUserTgId").value.trim(),
          }),
        });
        $("addUserUsername").value = "";
        $("addUserDisplay").value = "";
        $("addUserPassword").value = "";
        $("addUserTgId").value = "";
        showToast("បានបង្កើត User ថ្មីដោយជោគជ័យ!", "success");
        await loadUsers();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  // -------------------- Global Inline Action Hooks --------------------

  window.__tsbVerifyTarget = async (id) => {
    try {
      const res = await api(`/api/targets/${id}/verify`, { method: "POST" });
      showToast(`Verified: ${res.chat.title || res.chat.username || id}`, "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbToggleTarget = async (id, active) => {
    try {
      await api(`/api/targets/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: active }),
      });
      await loadTargets();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbDeleteTarget = async (id) => {
    try {
      await api(`/api/targets/${id}`, { method: "DELETE" });
      state.selectedTargetIds.delete(id);
      await loadTargets();
      showToast("បានលុបគោលដៅ", "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbTestBot = async (id) => {
    try {
      const res = await api(`/api/bots/${id}/test`, { method: "POST" });
      showToast(`Bot Online: @${res.telegram_bot.username}`, "success");
      await loadBots();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbToggleBotPolling = async (id, enabled) => {
    try {
      await api(`/api/bots/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ polling_enabled: enabled }),
      });
      await loadBots();
      showToast(enabled ? "បើក Telegram Polling រួចរាល់" : "បានបិទ Polling", "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbDeleteBot = async (id) => {
    try {
      await api(`/api/bots/${id}`, { method: "DELETE" });
      await loadBots();
      showToast("បានលុប Bot", "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbRetryFailed = async (id) => {
    try {
      await api(`/api/broadcasts/${id}/retry-failed`, { method: "POST" });
      showToast("Smart Bot កំពុងផ្ញើឡើងវិញ...", "info");
      await loadHistory();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbSendNow = async (id) => {
    try {
      await api(`/api/broadcasts/${id}/send-now`, { method: "POST" });
      showToast("Smart Bot កំពុងផ្ញើឥឡូវនេះ...", "success");
      startPollTimer(id);
      await loadHistory();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbToggleUserRole = async (id, role) => {
    try {
      await api(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify({ role }) });
      await loadUsers();
      showToast("បានប្តូរ Role របស់ User", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbToggleUserActive = async (id, is_active) => {
    try {
      await api(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify({ is_active }) });
      await loadUsers();
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  window.__tsbDeleteUser = async (id) => {
    try {
      await api(`/api/users/${id}`, { method: "DELETE" });
      await loadUsers();
      showToast("បានលុប User", "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  };

  // Boot
  setupAuthEvents();
  setupNavigation();
  setupComposer();
  setupTargetsEvents();
  setupSmartBotEvents();
  setupHistoryAndUsersEvents();
  checkSession();
})();
