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
    previewUrls: [],
    activeBroadcast: null,
    language: localStorage.getItem("tsb-language") === "en" ? "en" : "km",
    theme: localStorage.getItem("tsb-theme") === "light" ? "light" : "dark",
  };

  const $ = (id) => document.getElementById(id);
  const languagePairs = [
    ["PDMCARE Smart Broadcaster", "PDMCARE Smart Broadcaster"],
    ["Telegram Smart Broadcaster — ប្រព័ន្ធផ្ញើរូបភាពឆ្លាតវៃ", "Telegram Smart Broadcaster — Smart image delivery"],
    ["ផ្ញើរូបភាពតែម្តងទៅច្រើន Telegram Group & Channel • គាំទ្រច្រើន User", "Send images to multiple Telegram groups and channels • Multi-user support"],
    ["ចូលគណនី (Login)", "Sign in"],
    ["បង្កើតគណនីថ្មី (Register)", "Create account"],
    ["ឈ្មោះគណនី (Username)", "Username"],
    ["ពាក្យសម្ងាត់ (Password)", "Password"],
    ["admin ឬ staff", "admin or staff"],
    ["ចូលប្រើប្រាស់", "Sign in"],
    ["គណនីសាកល្បង (២ នាក់ស្រាប់សម្រាប់តេស្ត Multi-User):", "Demo accounts (ready for multi-user testing):"],
    ["👤 Admin (admin / admin123)", "👤 Admin (admin / admin123)"],
    ["👥 User 2 (staff / staff123)", "👥 User 2 (staff / staff123)"],
    ["ឧ. user3 (អក្សរឡាតាំង)", "e.g. user3 (Latin letters)"],
    ["ឈ្មោះបង្ហាញ (Display Name)", "Display name"],
    ["ឧ. សុខា (ផ្នែកលក់)", "e.g. Sokha (Sales)"],
    ["ពាក្យសម្ងាត់ (យ៉ាងតិច ៦ តួ)", "Password (at least 6 characters)"],
    ["Telegram User ID (ស្រេចចិត្ត - សម្រាប់ផ្ញើតាម Bot)", "Telegram user ID (optional, for bot messaging)"],
    ["ឧ. 123456789", "e.g. 123456789"],
    ["ចុះឈ្មោះ និងចូលប្រើ", "Register and sign in"],
    ["Multi-User + Smart Bot", "Multi-user + Smart Bot"],
    ["ផ្ញើរូបភាព (Broadcast)", "Broadcast"],
    ["Group & Channel", "Groups & Channels"],
    ["Smart Bot ជំនួយការ", "Smart Bot assistant"],
    ["ប្រវត្តិផ្ញើ (History)", "Broadcast history"],
    ["អ្នកប្រើប្រាស់ (Users)", "Users"],
    ["ចាកចេញ (Logout)", "Sign out"],
    ["ផ្ញើរូបភាពទៅច្រើន Telegram Group / Channel", "Broadcast to Telegram groups and channels"],
    ["បង្ហោះរូបភាពតែម្តង ហើយឱ្យ Smart Bot ចែកចាយដោយសុវត្ថិភាព", "Upload once and let Smart Bot deliver safely"],
    ["គ្រប់គ្រង Telegram Group & Channel", "Manage Telegram groups and channels"],
    ["បន្ថែម កែសម្រួល និងផ្ទៀងផ្ទាត់គោលដៅផ្ញើ", "Add, edit, and verify broadcast targets"],
    ["Smart Bot ជំនួយការ និង Bot Token", "Smart Bot assistant and bot tokens"],
    ["ភ្ជាប់ Bot Token, កំណត់ Delay/Retry និងមើល Logs", "Connect bot tokens, configure delivery, and review logs"],
    ["ប្រវត្តិការផ្ញើ (Multi-User Audit History)", "Broadcast history and audit log"],
    ["តាមដានថាតើ User ណាផ្ញើទៅណាខ្លះ និងលទ្ធផលជាក់ស្តែង", "Track who sent what, where, and the delivery results"],
    ["អ្នកប្រើប្រាស់ច្រើននាក់ (Multi-User)", "Team users"],
    ["គ្រប់គ្រងគណនីចាប់ពី ២ នាក់ឡើងទៅ និងភ្ជាប់ Telegram ID", "Manage team accounts and their Telegram IDs"],
    ["Admin (អ្នកគ្រប់គ្រង)", "Administrator"],
    ["Member (អ្នកប្រើប្រាស់)", "Member"],
    ["ចូលប្រព័ន្ធបានជោគជ័យ!", "Signed in successfully!"],
    ["Smart Bot បានបង្កើត Caption រួចរាល់!", "Smart Bot generated your caption!"],
    ["បង្កើត Caption", "Generate caption"],
    ["បានបន្ថែម Group/Channel ថ្មី!", "Group or channel added!"],
    ["នាំចូលបាន", "Imported"],
    ["គោលដៅ!", "targets!"],
    ["ភ្ជាប់ Telegram Bot បានជោគជ័យ!", "Telegram bot connected successfully!"],
    ["បានរក្សាទុកការកំណត់ Smart Bot!", "Smart Bot settings saved!"],
    ["បានបង្កើត User ថ្មីដោយជោគជ័យ!", "New user created successfully!"],
    ["បានធ្វើបច្ចុប្បន្នភាពគណនី!", "Account updated!"],
    ["បានប្តូរ Role របស់ User", "User role updated"],
    ["Verified:", "Verified:"],
    ["ផ្ញើរូបភាព", "Send images"],
    ["កំពុងត្រៀមផ្ញើ...", "Preparing broadcast..."],
    ["កំពុងបង្កើត", "Generating..."],
    ["មិនទាន់មាន Group/Channel សកម្មទេ។ សូមបន្ថែមក្នុងផ្ទាំង Group & Channel។", "No active groups or channels. Add targets in the Groups & Channels tab."],
    ["👤 ផ្ញើដោយ៖", "👤 Sent by:"],
    ["📊 ", "📊 "],
    ["កំពុងផ្ញើឡើងវិញ (Failed)", "Retry failed"],
    ["ប្តូរជា Member", "Make member"],
    ["ដំឡើងជា Admin", "Promote to admin"],
    ["កំពុងប្រើ Demo Mode", "using demo mode"],
    ["ប្រូម៉ូសិនពិសេស (Promo)", "Special promotion"],
    ["សេចក្តីជូនដំណឹង (Announcement)", "Announcement"],
    ["Flash Sale ប្រញាប់ឡើង", "Flash sale"],
    ["ណែនាំផលិតផល (Product Showcase)", "Product showcase"],
    ["Active", "សកម្ម"],
    ["Paused", "ផ្អាក"],
    ["Disabled", "បានបិទ"],
    ["Polling ON", "Polling បើក"],
    ["Polling OFF", "Polling បិទ"],
    ["completed", "បានបញ្ចប់"],
    ["sent", "បានផ្ញើ"],
    ["sending", "កំពុងផ្ញើ"],
    ["queued", "កំពុងរង់ចាំ"],
    ["scheduled", "បានកំណត់ពេល"],
    ["partial", "បានខ្លះ"],
    ["pending", "រង់ចាំ"],
    ["failed", "បរាជ័យ"],
    ["Completed", "បានបញ្ចប់"],
    ["Partial", "បានខ្លះ"],
    ["Sending", "កំពុងផ្ញើ"],
    ["Scheduled", "បានកំណត់ពេល"],
    ["Failed", "បរាជ័យ"],
    ["១. រូបភាព និងខ្លឹមសារ (Media & Caption)", "1. Media and caption"],
    ["Multi-Image Supported", "Multiple images supported"],
    ["ចុចជ្រើសរើស ឬអូសរូបភាពដាក់ទីនេះ", "Choose images or drag and drop them here"],
    ["គាំទ្រ JPG, PNG, WEBP, GIF (១ ទៅ ១០ រូបភាពក្នុងម្តង)", "JPG, PNG, WEBP, GIF supported (1–10 images per broadcast)"],
    ["🤖 Smart Bot ជួយសរសេរ Caption", "🤖 Smart Bot caption assistant"],
    ["-- ជ្រើសរើសគំរូ Caption --", "-- Choose a caption template --"],
    ["រួសរាយ (Friendly)", "Friendly"],
    ["បន្ទាន់ (Flash Sale)", "Urgent (Flash sale)"],
    ["ផ្លូវការ (Formal)", "Formal"],
    ["✨ បង្កើត Caption", "✨ Generate caption"],
    ["ចុចបន្ថែម Tag ឆ្លាតវៃ៖", "Insert a smart tag:"],
    ["ខ្លឹមសារ Caption", "Caption"],
    ["សរសេរខ្លឹមសារដែលត្រូវផ្ញើទៅជាមួយរូបភាព...", "Write a message to send with your images..."],
    ["ឈ្មោះប៊ូតុងភ្ជាប់ Link (ស្រេចចិត្ត - ១ រូបភាព)", "Link button label (optional; single image only)"],
    ["ឧ. 🛒 ទិញឥឡូវនេះ", "e.g. 🛒 Shop now"],
    ["URL Link", "Link URL"],
    ["ការកំណត់ Smart Bot ពេលផ្ញើ", "Smart Bot delivery settings"],
    ["របៀបផ្ញើ (Mode)", "Delivery mode"],
    ["Demo Mode (សាកល្បង)", "Demo mode"],
    ["ជ្រើសរើស Bot", "Select bot"],
    ["Default Active Bot", "Default active bot"],
    ["កំណត់ម៉ោងផ្ញើ (ទុកទទេ = ផ្ញើភ្លាមៗ)", "Schedule delivery (leave blank to send now)"],
    ["លុបម៉ោងកំណត់ (ផ្ញើភ្លាមៗ)", "Clear schedule (send now)"],
    ["Smart Anti-Flood Delay (វិនាទី)", "Anti-flood delay (seconds)"],
    ["Auto-Retry ពេល Error (ដង)", "Automatic retries"],
    ["២. ជ្រើសរើស Group & Channel គោលដៅ", "2. Choose target groups and channels"],
    ["បានជ្រើស", "selected"],
    ["ស្វែងរក Group / Channel...", "Search groups or channels..."],
    ["ទាំងអស់", "All types"],
    ["គ្រប់ប្រភេទ", "All categories"],
    ["✓ ជ្រើសទាំងអស់", "✓ Select all"],
    ["✕ ដកចេញទាំងអស់", "✕ Clear selection"],
    ["🚀 ផ្ញើរូបភាពឥឡូវនេះ (Broadcast)", "🚀 Start broadcast"],
    ["⚡ ស្ថានភាព Smart Bot កំពុងដំណើរការ", "⚡ Smart Bot delivery progress"],
    ["🚀 ផ្ញើឥឡូវនេះ", "🚀 Send now"],
    ["បន្ថែម Telegram Group / Channel", "Add a Telegram group or channel"],
    ["ឈ្មោះសម្គាល់", "Display name"],
    ["ឧ. ក្រុមអតិថិជន VIP", "e.g. VIP customer group"],
    ["Chat ID ឬ @ChannelUsername", "Chat ID or @channelusername"],
    ["ឧ. -1001234567890 ឬ @my_channel", "e.g. -1001234567890 or @my_channel"],
    ["ប្រភេទ", "Type"],
    ["ក្រុម / Tag", "Group / tag"],
    ["+ បន្ថែមគោលដៅ", "+ Add target"],
    ["បញ្ចូលច្រើនព្រមគ្នា (Bulk Import)", "Bulk import"],
    ["មួយជួរមួយគោលដៅ៖", "One target per line:"],
    ["នាំចូលទាំងអស់ (Bulk Import)", "Import all targets"],
    ["បញ្ជី Group & Channel ទាំងអស់", "All groups and channels"],
    ["ភ្ជាប់ Telegram Bot Token", "Connect a Telegram bot"],
    ["ឈ្មោះ Bot", "Bot name"],
    ["ឧ. My Shop Smart Bot", "e.g. My Shop Smart Bot"],
    ["បើក Interactive Polling (ប្រើ", "Enable interactive polling (use"],
    ["និងផ្ញើរូបភាពតាម Telegram ផ្ទាល់)", "and send images directly through Telegram)"],
    ["Test & Save Bot", "Test and save bot"],
    ["ការកំណត់ Smart Bot Engine", "Smart Bot engine settings"],
    ["Delay លំនាំដើម (វិនាទី)", "Default delay (seconds)"],
    ["ចំនួន Retry លំនាំដើម", "Default retries"],
    ["ហត្ថលេខា Smart Bot (Auto Signature)", "Smart Bot signature"],
    ["បន្ថែមហត្ថលេខានេះនៅខាងក្រោមគ្រប់ Caption ស្វ័យប្រវត្តិ", "Automatically append this signature to every caption"],
    ["អនុញ្ញាតឱ្យ User ផ្ញើរូបភាពចូល Bot ក្នុង Telegram ដើម្បី Broadcast ដោយស្វ័យប្រវត្តិ", "Allow users to send images to the Telegram bot for automatic broadcasts"],
    ["រក្សាទុកការកំណត់", "Save settings"],
    ["📡 Smart Bot Activity Logs (ពេលដំណើរការ)", "📡 Smart Bot activity logs"],
    ["↻ Refresh", "↻ Refresh"],
    ["ប្រវត្តិការផ្ញើទាំងអស់ (Multi-User Audit History)", "Broadcast history and audit log"],
    ["គ្រប់ User ទាំងអស់", "All users"],
    ["គ្រប់ស្ថានភាព", "All statuses"],
    ["គណនីរបស់ខ្ញុំ (My Profile)", "My profile"],
    ["ឈ្មោះបង្ហាញ", "Display name"],
    ["Telegram User ID (សម្រាប់ផ្ញើរូបតាម Bot)", "Telegram user ID (for bot messaging)"],
    ["ប្តូរពាក្យសម្ងាត់ថ្មី (ទុកទទេបើមិនប្តូរ)", "New password (leave blank to keep current)"],
    ["រក្សាទុកព័ត៌មាន", "Save profile"],
    ["+ បង្កើត User ថ្មី (Admin Only)", "+ Create user (admin only)"],
    ["Display Name", "Display name"],
    ["Role (តួនាទី)", "Role"],
    ["Member / Staff", "Member / staff"],
    ["Telegram User ID (ស្រេចចិត្ត)", "Telegram user ID (optional)"],
    ["បង្កើតគណនី User", "Create user account"],
    ["បញ្ជីអ្នកប្រើប្រាស់ក្នុងប្រព័ន្ធ (Team Users)", "Team members"],
    ["មិនទាន់មាន Activity Logs ទេ។", "No activity logs yet."],
    ["មិនទាន់មានប្រវត្តិផ្ញើរូបភាពទេ។", "No broadcast history yet."],
    ["មិនទាន់មានគោលដៅទេ។", "No targets yet."],
    ["មិនមាន Group/Channel សកម្មទេ។ សូមបន្ថែមក្នុងផ្ទាំង Group & Channel។", "No active groups or channels. Add targets in the Groups & Channels tab."],
    ["មិនទាន់មាន Telegram Bot Token ទេ (កំពុងប្រើ Demo Mode)។", "No Telegram bot connected. Demo mode is available."],
    ["សូមជ្រើសរើសរូបភាព ឬសរសេរ Caption ជាមុនសិន", "Choose an image or write a caption first."],
    ["សូមជ្រើសរើសយ៉ាងតិច ១ Group ឬ Channel", "Select at least one group or channel."],
    ["អាចបង្ហោះបានច្រើនបំផុត ១០ រូបភាពក្នុងម្តង", "You can upload up to 10 images per broadcast."],
    ["មិនមែនជារូបភាពទេ", "is not an image."],
    ["បានបន្ថែម Group/Channel ថ្មី!", "Target added successfully."],
    ["បានរក្សាទុកការកំណត់ Smart Bot!", "Smart Bot settings saved."],
    ["បានធ្វើបច្ចុប្បន្នភាពគណនី!", "Profile updated."],
    ["ចូលប្រព័ន្ធបានជោគជ័យ!", "Signed in successfully."],
    ["បានចាកចេញពីគណនី", "Signed out."],
    ["បានបង្កើតគណនី និងចូលប្រព័ន្ធបានជោគជ័យ!", "Account created and signed in."],
    ["បានបង្កើត User ថ្មីដោយជោគជ័យ!", "User created successfully."],
    ["បានលុបគោលដៅ", "Target deleted."],
    ["បានលុប Bot", "Bot deleted."],
    ["បានលុប User", "User deleted."],
    ["បើក Polling", "Enable polling"],
    ["បិទ Polling", "Disable polling"],
    ["លុប", "Delete"],
    ["បើក", "Enable"],
    ["បិទ", "Disable"],
    ["បរាជ័យ", "failed"],
    ["ផ្ញើដោយ៖", "Sent by:"],
    ["ប្រភេទ៖", "Category:"],
    ["ដោយ៖", "Created by:"],
    ["មិនទាន់ភ្ជាប់", "Not connected"],
    ["ចូលរួម៖", "Joined:"],
    ["ចំនួនមានកំណត់សម្រាប់ថ្ងៃទី", "Limited availability for"],
    ["បានជ្រើស", "selected"],
    ["គ្រប់ User ទាំងអស់", "All users"],
  ];
  const translations = {
    en: new Map(languagePairs),
    km: new Map(languagePairs.map(([khmer, english]) => [english, khmer])),
  };

  function localizeTree(root = document.body) {
    if (root.nodeType === Node.TEXT_NODE) {
      const trimmed = root.nodeValue.trim();
      const translated = translations[state.language].get(trimmed);
      if (translated) root.nodeValue = root.nodeValue.replace(trimmed, translated);
      return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const original = node.nodeValue;
      const trimmed = original.trim();
      const translated = translations[state.language].get(trimmed);
      if (translated) {
        node.nodeValue = original.replace(trimmed, translated);
      }
    }

    root.querySelectorAll?.("[placeholder], [title], [aria-label]").forEach((el) => {
      ["placeholder", "title", "aria-label"].forEach((attr) => {
        const value = el.getAttribute(attr);
        const translated = value && translations[state.language].get(value);
        if (translated) el.setAttribute(attr, translated);
      });
    });
  }

  function applyLanguage() {
    state.language = $("languageSelect").value;
    document.documentElement.lang = state.language;
    localStorage.setItem("tsb-language", state.language);
    localizeTree();
    document.title = translations[state.language].get(document.title) || document.title;
    updateSelectedCountBadge();
    $("usersCountBadge").textContent =
      state.language === "en" ? `${state.users.length} users` : `${state.users.length} នាក់`;
    if (state.user) {
      $("sidebarUserRole").textContent =
        state.language === "en"
          ? state.user.role === "admin" ? "Administrator" : "Member"
          : state.user.role === "admin" ? "Admin (អ្នកគ្រប់គ្រង)" : "Member (អ្នកប្រើប្រាស់)";
    }
    if (state.activeBroadcast) renderLiveProgress(state.activeBroadcast);
    if (state.user) loadHistory().catch((err) => showToast(err.message, "error"));
    applyTheme();
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
    localStorage.setItem("tsb-theme", state.theme);
    $("themeIcon").textContent = state.theme === "dark" ? "☀️" : "🌙";
    $("themeLabel").textContent =
      state.language === "en"
        ? state.theme === "dark" ? "Light mode" : "Dark mode"
        : state.theme === "dark" ? "របៀបភ្លឺ" : "របៀបងងឹត";
  }

  function decorateButtons(root = document) {
    const buttons = [];
    if (root.matches?.("button.btn")) buttons.push(root);
    root.querySelectorAll?.("button.btn").forEach((button) => buttons.push(button));
    buttons.forEach((button) => {
      const label = button.textContent.trim();
      if (/^(?:[\u{1F000}-\u{1FAFF}\u2600-\u27BF]|[✓✕↻+×])/u.test(label)) {
        delete button.dataset.icon;
        return;
      }
      if (button.dataset.icon) return;
      button.dataset.icon = button.classList.contains("btn-danger")
        ? "🗑"
        : button.classList.contains("btn-primary")
          ? "↗"
          : "✦";
    });
  }

  function setupAppearanceEvents() {
    $("languageSelect").value = state.language;
    $("languageSelect").addEventListener("change", applyLanguage);
    $("themeToggle").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
    });
    applyTheme();
    applyLanguage();
    decorateButtons();
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        decorateButtons(mutation.target);
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
            localizeTree(node);
            decorateButtons(node);
          }
        });
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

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
      return new Date(iso).toLocaleString(state.language === "en" ? "en-US" : "km-KH");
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
    $("sidebarUserRole").textContent =
      state.language === "en"
        ? user.role === "admin" ? "Administrator" : "Member"
        : user.role === "admin" ? "Admin (អ្នកគ្រប់គ្រង)" : "Member (អ្នកប្រើប្រាស់)";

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

    $("delaySecondsInput").value = state.settings.default_delay_seconds || "0.3";
    $("concurrencySelect").value = state.settings.default_concurrency || "3";
    $("maxRetriesInput").value = state.settings.default_max_retries || "2";
    $("settingDelay").value = state.settings.default_delay_seconds || "0.3";
    $("settingConcurrency").value = state.settings.default_concurrency || "3";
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
    $("usersCountBadge").textContent =
      state.language === "en" ? `${state.users.length} users` : `${state.users.length} នាក់`;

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
      <div class="stat-chip">👥 ${state.language === "en" ? "Users" : "អ្នកប្រើ"}: <strong>${stats.active_users ?? 0}</strong></div>
      <div class="stat-chip">📢 ${state.language === "en" ? "Targets" : "គោលដៅ"}: <strong>${stats.active_targets ?? 0}</strong></div>
      <div class="stat-chip">✅ ${state.language === "en" ? "Sent" : "បានផ្ញើ"}: <strong>${stats.total_sent ?? 0}</strong></div>
    `;

    const list = res.broadcasts || [];
    const container = $("historyList");
    if (!list.length) {
      container.innerHTML = '<div class="muted">មិនទាន់មានប្រវត្តិផ្ញើរូបភាពទេ។</div>';
      return;
    }

    container.innerHTML = list
      .map((b) => {
        const deliverySummary = state.language === "en"
          ? `📊 ${b.sent_count}/${b.total_targets} sent (${b.failed_count} failed)`
          : `📊 ${b.sent_count}/${b.total_targets} ជោគជ័យ (${b.failed_count} បរាជ័យ)`;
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
                ${deliverySummary} •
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
                  ? `<button class="btn btn-secondary btn-sm" onclick="window.__tsbRetryFailed(${b.id})">${state.language === "en" ? "↻ Retry failed" : "↻ ផ្ញើឡើងវិញ (Failed)"}</button>`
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
      const suggestBtn = $("smartSuggestBtn");
      const original = suggestBtn.innerHTML;
      suggestBtn.disabled = true;
      suggestBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span> កំពុងបង្កើត';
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
      } finally {
        suggestBtn.disabled = false;
        suggestBtn.innerHTML = original;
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
    state.previewUrls.forEach((url) => URL.revokeObjectURL(url));
    state.previewUrls = [];
    grid.innerHTML = "";
    state.selectedFiles.forEach((file, idx) => {
      const wrap = document.createElement("div");
      wrap.className = "preview-item";
      const img = document.createElement("img");
      const previewUrl = URL.createObjectURL(file);
      state.previewUrls.push(previewUrl);
      img.src = previewUrl;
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
    $("selectedCountBadge").textContent =
      state.language === "en"
        ? `${state.selectedTargetIds.size} selected`
        : `${state.selectedTargetIds.size} បានជ្រើស`;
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

  async function optimizeImageFile(file) {
    if (!file || file.type === "image/gif" || file.size < 350 * 1024) {
      return file;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1600;
      let { width, height } = bitmap;
      if (width <= maxDim && height <= maxDim && file.size < 800 * 1024) {
        bitmap.close();
        return file;
      }
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
      if (!blob || blob.size >= file.size) {
        return file;
      }
      const baseName = file.name.replace(/\.[^.]+$/, "");
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    } catch {
      return file;
    }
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

    const btn = $("sendBroadcastBtn");
    const originalBtnHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> កំពុងរៀបចំ &amp; ផ្ញើ...';

    try {
      const shouldOptimize = $("autoCompressImages")?.checked;
      const filesToSend = shouldOptimize && state.selectedFiles.length
        ? await Promise.all(state.selectedFiles.map(optimizeImageFile))
        : state.selectedFiles;

      const fd = new FormData();
      filesToSend.forEach((file) => fd.append("images", file));
      fd.append("target_ids", JSON.stringify(targetIds));
      fd.append("caption", caption);
      fd.append("button_text", $("buttonTextInput").value.trim());
      fd.append("button_url", $("buttonUrlInput").value.trim());
      fd.append("mode", $("broadcastModeSelect").value);
      fd.append("bot_id", $("broadcastBotSelect").value);
      fd.append("concurrency", $("concurrencySelect").value);
      fd.append("delay_seconds", $("delaySecondsInput").value);
      fd.append("max_retries", $("maxRetriesInput").value);
      const schedRaw = $("scheduleAtInput").value.trim();
      let schedIso = "";
      if (schedRaw) {
        const parsedDate = new Date(schedRaw);
        schedIso = Number.isNaN(parsedDate.getTime()) ? schedRaw : parsedDate.toISOString();
      }
      fd.append("scheduled_at", schedIso);

      const res = await api("/api/broadcasts", { method: "POST", body: fd });
      const b = res.broadcast;
      showToast(
        b.status === "scheduled"
          ? state.language === "en"
            ? `Broadcast #${b.id} scheduled successfully.`
            : `Smart Bot បានកំណត់ម៉ោងផ្ញើ #${b.id} រួចរាល់!`
          : state.language === "en"
            ? `Broadcasting to ${b.total_targets} targets.`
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
      btn.innerHTML = originalBtnHtml;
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
    }, 300);
  }

  function renderLiveProgress(b) {
    state.activeBroadcast = b;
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
    badge.textContent = state.language === "en"
      ? b.status
      : translations.km.get(b.status) || b.status;

    const sendNowBtn = $("liveSendNowBtn");
    if (b.status === "scheduled") {
      sendNowBtn.classList.remove("hidden");
      sendNowBtn.onclick = () => window.__tsbSendNow(b.id);
    } else {
      sendNowBtn.classList.add("hidden");
      sendNowBtn.onclick = null;
    }

    const schedNote = b.status === "scheduled" && b.scheduled_at
      ? state.language === "en"
        ? ` • ⏰ Scheduled: ${formatDate(b.scheduled_at)}`
        : ` • ⏰ កំណត់ម៉ោងផ្ញើ៖ ${formatDate(b.scheduled_at)}`
      : "";
    $("liveProgressSummary").textContent = state.language === "en"
      ? `Broadcast #${b.id} • Sent ${b.sent_count}/${b.total_targets} • Failed ${b.failed_count} (${pct}%)${schedNote}`
      : `Broadcast #${b.id} • ជោគជ័យ ${b.sent_count}/${b.total_targets} • បរាជ័យ ${b.failed_count} (${pct}%)${schedNote}`;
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
            default_concurrency: $("settingConcurrency").value,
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
  setupAppearanceEvents();
  setupNavigation();
  setupComposer();
  setupTargetsEvents();
  setupSmartBotEvents();
  setupHistoryAndUsersEvents();
  checkSession();
})();
