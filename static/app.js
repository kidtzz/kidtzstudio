const moduleListEl = document.getElementById("module-list");
const moduleTitleEl = document.getElementById("module-title");
const moduleDescEl = document.getElementById("module-desc");
const moduleFormEl = document.getElementById("module-form");

const jobDetailSectionEl = document.getElementById("job-detail-section");
const detailTitleEl = document.getElementById("detail-title");
const btnBackJobEl = document.getElementById("btn-back-job");
const btnDetailCancelEl = document.getElementById("btn-detail-cancel");
let openDetailJobId = null;

btnBackJobEl.onclick = () => {
  openDetailJobId = null;
  jobDetailSectionEl.classList.add("hidden");
  const subBtn2 = moduleFormEl?.querySelector('button[type="submit"]');
  if (subBtn2) subBtn2.textContent = "Generate";
  if (moduleFormEl) {
    moduleFormEl.onsubmit = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const url = (moduleFormEl.elements["shopee_url"]?.value || "").trim();
      if (!url) return;
      const sep = url.includes("#") ? "&" : "#";
      window.open(`${url}${sep}kidtz_url=${encodeURIComponent(url)}`, "_blank");
    };
  }
  workspaceEl.classList.remove("hidden");
  resultsSectionEl.classList.toggle("hidden", activeQueue.length === 0);
};

btnDetailCancelEl.onclick = async () => {
  if (!openDetailJobId) return;
  await fetch(`/api/jobs/${openDetailJobId}/cancel`, { method: "POST" });
};

function openJobDetail(jobId) {
  document.getElementById("shopee-sheet-panel")?.classList.add("hidden");
  document.getElementById("shopee-history-panel")?.classList.add("hidden");
  if (resultsSectionEl) resultsSectionEl.style.removeProperty("display");
  openDetailJobId = jobId;
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  historySectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.remove("hidden");
  const item = activeQueue.find((x) => x.jobId === jobId);
  const j = item?.data || { id: jobId, status: "queued", progress: 0, stage: "Memuat..." };
  detailTitleEl.textContent = j.input_data?.source_title || j.input_data?.url || j.module_name || jobId;
  updateStatusUI(j);
  btnDetailCancelEl.classList.toggle("hidden", j.status !== "queued" && j.status !== "running");
  renderResults(j.result?.videos || [], jobId);
}
const statusBadgeEl = document.getElementById("status-badge");
const statusStageEl = document.getElementById("status-stage");
const statusPercentEl = document.getElementById("status-percent");
const progressBarEl = document.getElementById("progress-bar");
const statusLogsEl = document.getElementById("status-logs");
const statusErrorEl = document.getElementById("status-error");

const resultsSectionEl = document.getElementById("results-section");
const resultsGridEl = document.getElementById("results-grid");
const btnDownloadZipEl = document.getElementById("btn-download-zip");

document.getElementById("nav-history").onclick = () => showHistory();
const AI_FIELD_NAMES = new Set([
  "llm_provider",
  "llm_model",
  "image_provider",
  "parallel_render",
  "video_encoder",
]);
const aiSettingsByModule = JSON.parse(localStorage.getItem("vidforge_ai_settings") || "{}");
const btnAiSettingsEl = document.getElementById("btn-ai-settings");
const btnUploadCookiesEl = document.getElementById("btn-upload-cookies");
btnUploadCookiesEl.onclick = () => {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = ".txt";
  inp.onchange = async () => {
    if (!inp.files?.[0]) return;
    const fd = new FormData();
    fd.append("file", inp.files[0]);
    const r = await fetch("/api/cookies/upload", { method: "POST", body: fd });
    if (r.ok) alert("cookies.txt tersimpan!");
  };
  inp.click();
};
const aiModalEl = document.getElementById("ai-modal");
const aiModalFieldsEl = document.getElementById("ai-modal-fields");

btnAiSettingsEl.onclick = () => openAiModal();
document.getElementById("btn-close-ai").onclick = () => aiModalEl.classList.add("hidden");
document.getElementById("btn-save-ai").onclick = () => saveAiModal();
const workspaceEl = document.getElementById("workspace");
const historySectionEl = document.getElementById("history-section");
const historyListEl = document.getElementById("history-list");
const analyticsSectionEl = document.getElementById("analytics-section");
const analyticsContentEl = document.getElementById("analytics-content");
const analyticsAccountEl = document.getElementById("analytics-account");
const scheduleSectionEl = document.getElementById("schedule-section");
const scheduleContentEl = document.getElementById("schedule-content");
document.getElementById("nav-schedule").onclick = () => showSchedule();
document.getElementById("btn-run-schedule").onclick = async () => {
  const r = await (await fetch("/api/schedule/run-now", { method: "POST" })).json();
  alert(`Berhasil memulai ${r.started_jobs?.length || 0} job baru! Cek di Riwayat.`);
  showSchedule();
};
const ttAnalyticsContentEl = document.getElementById("tiktok-analytics-content");
const ttAnalyticsAccountEl = document.getElementById("tiktok-analytics-account");
document.getElementById("nav-analytics").onclick = () => showAnalytics();
analyticsAccountEl.onchange = () => loadYouTubeAnalytics();
ttAnalyticsAccountEl.onchange = () => loadTikTokAnalytics();

let modules = [];
let activeModule = null;
const jobsByModule = {};
const liveJobsQueueEl = document.getElementById("live-jobs-queue");
const activeQueue = JSON.parse(localStorage.getItem("vidforge_queue") || "[]");

function saveQueue() {
  localStorage.setItem("vidforge_queue", JSON.stringify(activeQueue.slice(0, 15)));
}

function renderLiveQueue() {
  if (!liveJobsQueueEl) return;
  const filtered = activeModule
    ? activeQueue.filter((item) => (item.moduleId || item.data?.module) === activeModule.id)
    : activeQueue;
  if (!filtered.length) {
    liveJobsQueueEl.innerHTML = "";
    resultsSectionEl.classList.add("hidden");
    return;
  }
  if (!workspaceEl.classList.contains("hidden")) {
    resultsSectionEl.classList.remove("hidden");
  }
  liveJobsQueueEl.innerHTML = "";
  const runningItems = filtered.filter((item) => {
    const st = item.data?.status || "queued";
    return st === "queued" || st === "running";
  });
  const finishedItems = filtered.filter((item) => {
    const st = item.data?.status || "queued";
    return st !== "queued" && st !== "running";
  });

  const appendQueueCard = (item) => {
    const j = item.data || { id: item.jobId, module_name: item.moduleId, status: "queued", progress: 0, stage: "Menunggu..." };
    const src = j.result?.videos?.[0]?.title || j.input_data?.source_title || j.input_data?.url || j.input_data?.product_name || j.input_data?.topic || j.id;
    const card = document.createElement("div");
    card.className = "status-box";
    card.style.marginTop = "0";
    card.style.padding = "10px 12px";
    card.innerHTML = `
      <div class="status-row" style="margin-bottom:0;gap:8px;cursor:pointer;" onclick="openJobDetail('${j.id}')">
        <span class="pill ${j.status}">${j.status}</span>
        <strong style="font-size:0.85rem;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(src)}</strong>
        <span style="font-size:0.82rem;font-weight:600;">${j.progress ?? 0}%</span>
        <button type="button" class="btn-icon" style="padding:3px 8px;" onclick="event.stopPropagation();removeQueueJob('${j.id}')">✕</button>
      </div>
      <div class="muted" style="margin:4px 0 0;font-size:0.78rem;cursor:pointer;" onclick="openJobDetail('${j.id}')">${escapeHtml(j.stage || "")}</div>
    `;
    liveJobsQueueEl.appendChild(card);
  };

  runningItems.forEach(appendQueueCard);
  if (runningItems.length && finishedItems.length) {
    const sep = document.createElement("div");
    sep.className = "muted";
    sep.style.cssText = "font-size:0.78rem;font-weight:600;margin:6px 0 2px;padding-top:8px;border-top:1px solid var(--border);";
    sep.textContent = "Selesai";
    liveJobsQueueEl.appendChild(sep);
  }
  finishedItems.forEach(appendQueueCard);
}

async function cancelQueueJob(jobId) {
  await fetch(`/api/jobs/${jobId}/cancel`, { method: "POST" });
}

function removeQueueJob(jobId) {
  const idx = activeQueue.findIndex((x) => x.jobId === jobId);
  if (idx !== -1) activeQueue.splice(idx, 1);
  saveQueue();
  if (!openDetailJobId) renderLiveQueue();
}

function openQueueResult(jobId) {
  const item = activeQueue.find((x) => x.jobId === jobId);
  if (item?.data?.result?.videos) {
    renderResults(item.data.result.videos, jobId);
  }
}

setInterval(async () => {
  const running = activeQueue.filter((x) => !x.data || x.data.status === "queued" || x.data.status === "running");
  if (!running.length) return;
  for (const item of running) {
    try {
      const r = await fetch(`/api/jobs/${item.jobId}`);
      if (r.ok) item.data = await r.json();
    } catch (_) { }
  }
  saveQueue();
  if (!openDetailJobId) renderLiveQueue();
  if (openDetailJobId) {
    const cur = activeQueue.find((x) => x.jobId === openDetailJobId);
    if (cur?.data) {
      updateStatusUI(cur.data);
      btnDetailCancelEl.classList.toggle("hidden", cur.data.status !== "queued" && cur.data.status !== "running");
      if (cur.data.result?.videos?.length) renderResults(cur.data.result.videos, openDetailJobId);
    }
  }
}, 1500);
const formDraftsByModule = {};

function saveActiveJobs() {
  const toSave = {};
  for (const [mid, info] of Object.entries(jobsByModule)) {
    if (info.jobId && (!info.data || info.data.status === "queued" || info.data.status === "running")) {
      toSave[mid] = info.jobId;
    }
  }
  localStorage.setItem("vidforge_active_jobs", JSON.stringify(toSave));
}

async function init() {
  const res = await fetch("/api/modules");
  modules = await res.json();
  renderSidebar();
  if (modules.length > 0) {
    const saved = JSON.parse(localStorage.getItem("vidforge_active_jobs") || "{}");
    for (const [mid, jid] of Object.entries(saved)) {
      jobsByModule[mid] = { jobId: jid, timer: null, data: null };
      pollModuleJob(mid, jid);
    }
    const lastView = localStorage.getItem("vidforge_last_view");
    if (lastView === "history") {
      showHistory();
    } else if (lastView === "analytics") {
      showAnalytics();
    } else if (lastView === "schedule") {
      showSchedule();
    } else if (lastView === "shopee_history") {
      renderTopTabs("affiliate", "history");
      showShopeeHistory();
    } else if (lastView === "affiliate_dashboard") {
      showAffiliateDashboard();
    } else if (lastView && lastView.startsWith("module:")) {
      const mid = lastView.slice(7);
      selectModule(modules.some((m) => m.id === mid) ? mid : modules[0].id);
    } else {
      selectModule(modules[0].id);
    }
  } else {
    moduleTitleEl.textContent = "Tidak ada modul";
    moduleDescEl.textContent = "Tambahkan folder modul di direktori modules/.";
  }
}

function renderSidebar() {
  ["nav-analytics", "nav-schedule"].forEach((id) => {
    const el = document.getElementById(id)?.parentElement;
    if (el) el.style.display = "none";
  });
  moduleListEl.style.borderTop = "1px solid var(--border)";
  moduleListEl.style.paddingTop = "12px";
  moduleListEl.innerHTML = "";
  const groups = [
    { id: "clippers", label: "Clippers" },
    { id: "affiliate", label: "Affiliate" },
  ];
  groups.forEach((g) => {
    const btn = document.createElement("button");
    btn.id = `nav-group-${g.id}`;
    btn.className = "module-btn";
    btn.textContent = g.label;
    btn.onclick = () => {
      if (g.id === "clippers") {
        renderTopTabs("clippers", "dashboard");
        showAnalytics();
      } else {
        renderTopTabs("affiliate", "dashboard");
        showAffiliateDashboard();
      }
    };
    moduleListEl.appendChild(btn);
  });
}

function renderTopTabs(group, activeKey) {
  document.querySelectorAll(".module-btn").forEach((b) => b.classList.remove("active"));
  document.getElementById(`nav-group-${group}`)?.classList.add("active");

  let bar = document.getElementById("top-tabs-bar");
  if (!bar) {
    workspaceEl.parentElement.style.alignContent = "start";
    bar = document.createElement("div");
    bar.id = "top-tabs-bar";
    bar.style.cssText = "grid-column:1 / -1;width:100%;align-self:start;display:flex;align-items:center;gap:24px;border-bottom:1px solid var(--border);margin-bottom:4px;padding:0 4px;";
    workspaceEl.parentElement.prepend(bar);
  }

  const tabs = group === "clippers"
    ? [
      { key: "dashboard", label: "Dashboard", action: () => { renderTopTabs("clippers", "dashboard"); showAnalytics(); } },
      { key: "youtube_clips", label: "YouTube Clips", action: () => { renderTopTabs("clippers", "youtube_clips"); selectModule("youtube_clips"); } },
      { key: "live_clipper", label: "Live Clippers", action: () => { renderTopTabs("clippers", "live_clipper"); selectModule("live_clipper"); } },
      { key: "schedule", label: "Auto Schedule", action: () => { renderTopTabs("clippers", "schedule"); showSchedule(); } },
      { key: "history", label: "Riwayat", action: () => { renderTopTabs("clippers", "history"); showHistory(); } },
    ]
    : [
      { key: "dashboard", label: "Dashboard", action: () => { renderTopTabs("affiliate", "dashboard"); showAffiliateDashboard(); } },
      { key: "content", label: "Content", action: () => { renderTopTabs("affiliate", "content"); selectModule("shoope_content"); } },
      { key: "history", label: "History", action: () => { renderTopTabs("affiliate", "history"); showShopeeHistory(); } },
    ];

  bar.innerHTML = "";
  tabs.forEach((t) => {
    const btn = document.createElement("button");
    btn.type = "button";
    const isActive = t.key === activeKey;
    btn.textContent = t.label;
    btn.style.cssText = `background:none;border:none;border-bottom:2px solid ${isActive ? "var(--accent, #a3e635)" : "transparent"};color:${isActive ? "var(--text)" : "var(--muted)"};padding:10px 4px;font-size:0.88rem;font-weight:${isActive ? "600" : "500"};cursor:pointer;margin-bottom:-1px;`;
    btn.onclick = t.action;
    bar.appendChild(btn);
  });
}

function showAffiliateDashboard() {
  localStorage.setItem("vidforge_last_view", "affiliate_dashboard");
  renderTopTabs("affiliate", "dashboard");
  workspaceEl.classList.add("hidden");
  historySectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  document.getElementById("monitor-settings-section")?.classList.add("hidden");
  document.getElementById("channel-detail-section")?.classList.add("hidden");
  document.getElementById("shopee-sheet-panel")?.remove();
  document.getElementById("shopee-history-panel")?.remove();
  if (resultsSectionEl) {
    resultsSectionEl.classList.add("hidden");
    resultsSectionEl.style.display = "none";
  }

  let panel = document.getElementById("affiliate-dashboard-panel");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "affiliate-dashboard-panel";
    panel.className = "panel";
    panel.style.cssText = "grid-column:1 / -1;width:100%;padding:28px;text-align:center;color:var(--muted);";
    workspaceEl.parentElement.appendChild(panel);
  }
  panel.classList.remove("hidden");
  panel.style.cssText = "grid-column:1 / -1;width:100%;padding:20px;display:flex;flex-direction:column;gap:14px;";
  panel.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <strong style="font-size:1rem;">Monitoring Akun Affiliate</strong>
      <button type="button" id="btn-shopee-login" class="btn-download" style="margin:0;padding:6px 14px;font-size:0.82rem;cursor:pointer;">Generate Shoope Login</button>
    </div>
    <div style="font-size:0.82rem;color:var(--muted);font-weight:600;">Instagram</div>
    <div id="affiliate-ig-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat data Instagram...</div>
    </div>
    <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
      <span style="font-size:0.82rem;color:var(--muted);font-weight:600;">Facebook Page</span>
      <button type="button" id="btn-sync-fb-pages" class="btn-icon" title="Sync Page Baru" style="padding:2px 7px;font-size:0.75rem;cursor:pointer;">↻</button>
    </div>
    <div id="affiliate-fb-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat data Facebook Page...</div>
    </div>
    <div style="font-size:0.82rem;color:var(--muted);font-weight:600;margin-top:6px;">Threads</div>
    <div id="affiliate-threads-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat data Threads...</div>
    </div>
  `;
  document.getElementById("btn-sync-fb-pages")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "...";
    try {
      const r = await fetch("/api/affiliate/facebook/sync", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || "Gagal sync");
      showAffiliateDashboard();
    } catch (err) {
      alert("Sync gagal: " + err.message);
      btn.disabled = false;
      btn.textContent = "↻";
    }
  });
  document.getElementById("btn-shopee-login")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Membuka Chrome...";
    try {
      const r = await fetch("/api/affiliate/shopee/login", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || "Gagal membuka browser");
      btn.textContent = "Chrome Terbuka (Login lalu tutup)";
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
      btn.textContent = "Login Shopee (Browser)";
    }
  });
  (async () => {
    const grid = document.getElementById("affiliate-ig-grid");
    if (!grid) return;
    try {
      const res = await fetch("/api/affiliate/instagram/stats");
      const data = await res.json();
      const accs = data.accounts || [];
      if (!accs.length) {
        grid.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Belum ada akun Instagram terdaftar.</div>`;
        return;
      }
      grid.innerHTML = "";
      accs.forEach((a) => {
        const card = document.createElement("div");
        card.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;";
        if (a.error) {
          card.innerHTML = `<strong>${escapeHtml(a.label)}</strong><div style="color:#ef4444;font-size:0.8rem;">${escapeHtml(a.error)}</div>`;
        } else {
          card.style.cursor = "pointer";
          card.title = "Klik untuk lihat daftar konten Instagram";
          card.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:0.95rem;">@${escapeHtml(a.username || a.label)}</strong>
              <span class="badge" style="font-size:0.7rem;">IG</span>
            </div>
            <div style="display:flex;gap:14px;font-size:0.82rem;color:var(--muted);">
              <span><strong style="color:var(--text);">${a.followers_count ?? "-"}</strong> Followers</span>
              <span><strong style="color:var(--text);">${a.follows_count ?? "-"}</strong> Following</span>
              <span><strong style="color:var(--text);">${a.media_count ?? "-"}</strong> Posts</span>
            </div>
          `;
          card.onclick = () => openInstagramAccountViewer(a.label, `@${a.username || a.label}`);
        }
        grid.appendChild(card);
      });
    } catch (err) {
      grid.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
    }

    const fbGrid = document.getElementById("affiliate-fb-grid");
    if (!fbGrid) return;
    try {
      const fbRes = await fetch("/api/affiliate/facebook/stats");
      const fbData = await fbRes.json();
      const pages = fbData.pages || [];
      if (!pages.length) {
        fbGrid.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Belum ada Facebook Page terdaftar.</div>`;
        return;
      }
      fbGrid.innerHTML = "";
      pages.forEach((p) => {
        const card = document.createElement("div");
        card.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;";
        if (p.error) {
          card.innerHTML = `<strong>${escapeHtml(p.label)}</strong><div style="color:#ef4444;font-size:0.8rem;">${escapeHtml(p.error)}</div>`;
        } else {
          card.style.cursor = "pointer";
          card.title = "Klik untuk kelola postingan Page";
          card.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:0.95rem;">${escapeHtml(p.name || p.label)}</strong>
              <span class="badge" style="font-size:0.7rem;background:#1877f2;color:#fff;">FB</span>
            </div>
            <div style="display:flex;gap:14px;font-size:0.82rem;color:var(--muted);">
              <span><strong style="color:var(--text);">${p.followers_count ?? "-"}</strong> Followers</span>
              <span><strong style="color:var(--text);">${p.fan_count ?? "-"}</strong> Likes</span>
              <span><strong style="color:var(--text);">${p.posts_count ?? "-"}</strong> Posts</span>
            </div>
          `;
          card.onclick = () => openFacebookPageManager(p.label, p.name || p.label);
        }
        fbGrid.appendChild(card);
      });
    } catch (err) {
      fbGrid.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
    }

    const thGrid = document.getElementById("affiliate-threads-grid");
    if (!thGrid) return;
    try {
      const thRes = await fetch("/api/affiliate/threads/stats");
      const thData = await thRes.json();
      const thAccs = thData.accounts || [];
      if (!thAccs.length) {
        thGrid.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Belum ada akun Threads terdaftar.</div>`;
        return;
      }
      thGrid.innerHTML = "";
      thAccs.forEach((t) => {
        const card = document.createElement("div");
        card.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;";
        if (t.error) {
          card.innerHTML = `<strong>${escapeHtml(t.label)}</strong><div style="color:#ef4444;font-size:0.8rem;">${escapeHtml(t.error)}</div>`;
        } else {
          card.style.cursor = "pointer";
          card.title = "Klik untuk kelola postingan Threads";
          card.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:0.95rem;">@${escapeHtml(t.username || t.label)}</strong>
              <span class="badge" style="font-size:0.7rem;background:#111;color:#fff;border:1px solid var(--border);">Threads</span>
            </div>
            <div style="display:flex;gap:14px;font-size:0.82rem;color:var(--muted);">
              <span><strong style="color:var(--text);">${t.followers_count ?? "-"}</strong> Followers</span>
              <span><strong style="color:var(--text);">${t.posts_count ?? "-"}</strong> Posts</span>
            </div>
          `;
          card.onclick = () => openThreadsAccountViewer(t.label, `@${t.username || t.label}`);
        }
        thGrid.appendChild(card);
      });
    } catch (err) {
      thGrid.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
    }
  })();
}

function saveCurrentDraft() {
  if (!activeModule) return;
  const draft = {};
  for (const field of activeModule.input_schema) {
    if (AI_FIELD_NAMES.has(field.name) || field.type === "file") continue;
    const el = moduleFormEl.elements[field.name];
    if (el) draft[field.name] = el.value;
  }
  formDraftsByModule[activeModule.id] = draft;
}

function selectModule(moduleId) {
  document.getElementById("affiliate-dashboard-panel")?.remove();
  if (moduleId === "shoope_content" || moduleId === "shopee_threads") renderTopTabs("affiliate", "content");
  else renderTopTabs("clippers", moduleId);
  saveCurrentDraft();
  localStorage.setItem("vidforge_last_view", `module:${moduleId}`);
  resultsSectionEl.style.gridColumn = "";
  resultsSectionEl.classList.remove("hidden");
  resultsSectionEl.style.removeProperty("display");
  workspaceEl.classList.remove("hidden");
  historySectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  document.getElementById("monitor-settings-section")?.classList.add("hidden");
  document.getElementById("channel-detail-section")?.classList.add("hidden");
  openDetailJobId = null;

  activeModule = modules.find((m) => m.id === moduleId);
  if (!activeModule) return;

  document.querySelectorAll(".module-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.id === moduleId);
  });

  moduleTitleEl.textContent = activeModule.name;
  moduleDescEl.textContent = "";
  btnUploadCookiesEl.classList.toggle("hidden", moduleId !== "live_clipper");
  const mJob = jobsByModule[moduleId];
  if (!formDraftsByModule[moduleId] && mJob?.data?.input_data) {
    formDraftsByModule[moduleId] = { ...mJob.data.input_data };
  }
  renderForm(activeModule.input_schema);
  renderShopeeSheetPanel(moduleId);

  const submitBtn = moduleFormEl.querySelector("button[type='submit']");
  if (activeQueue.length > 0) {
    resultsSectionEl.classList.remove("hidden");
    renderLiveQueue();
  }
  if (mJob && mJob.data) {
    statusBoxEl.classList.remove("hidden");
    updateStatusUI(mJob.data);
    if (mJob.data.status === "queued" || mJob.data.status === "running") {
      if (submitBtn) submitBtn.disabled = true;
      resultsSectionEl.classList.add("hidden");
    } else if (mJob.data.status === "done") {
      if (submitBtn) submitBtn.disabled = false;
      renderResults(mJob.data.result?.videos || [], mJob.jobId);
    } else {
      if (submitBtn) submitBtn.disabled = false;
      resultsSectionEl.classList.add("hidden");
    }
  } else {
    resultsSectionEl.classList.add("hidden");
    if (submitBtn) submitBtn.disabled = false;
  }
}

async function loadModuleHistory(moduleId) {
  const el = document.getElementById("module-history");
  if (!el) return;
  const jobs = (await (await fetch("/api/jobs")).json()).filter(
    (j) => j.module_name === moduleId && j.status === "done"
  );
  if (!jobs.length) {
    el.innerHTML = "";
    return;
  }
  el.innerHTML = `<p class="sidebar-label" style="margin:4px 0 0;">RIWAYAT ${escapeHtml(moduleId.toUpperCase())}</p>`;
  jobs.slice(0, 5).forEach((j) => {
    const src = j.result?.videos?.[0]?.title || j.input_data?.source_title || j.input_data?.url || j.input_data?.product_name || j.input_data?.topic || j.id;
    const row = document.createElement("div");
    row.className = "status-box";
    row.style.marginTop = "0";
    row.style.padding = "10px 12px";
    row.innerHTML = `
      <div class="status-row" style="margin-bottom:0;">
        <span class="muted" style="margin:0;flex:1;font-size:0.82rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(src)}</span>
        <span class="pill">${formatBytes(j.size_bytes || 0)}</span>
        <button type="button" class="btn-icon" onclick="openJobResult('${j.id}')">Buka</button>
        <button type="button" class="btn-icon" style="color:var(--error);" onclick="deleteModuleJob('${j.id}','${moduleId}')">✕</button>
      </div>
    `;
    el.appendChild(row);
  });
}

async function deleteModuleJob(jobId, moduleId) {
  await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
  loadModuleHistory(moduleId);
}

function buildFieldEl(field, savedVal) {
  const wrapper = document.createElement("div");
  wrapper.className = "field";

  const label = document.createElement("label");
  label.textContent = field.label || field.name;
  label.htmlFor = `field-${field.name}`;
  wrapper.appendChild(label);

  const val = savedVal !== undefined ? savedVal : (field.default ?? "");
  let input;
  if (field.type === "select") {
    input = document.createElement("select");
    (field.options || []).forEach((opt) => {
      const option = document.createElement("option");
      option.value = opt.value;
      option.textContent = opt.label;
      if (opt.value === val) option.selected = true;
      input.appendChild(option);
    });
  } else if (field.type === "textarea") {
    input = document.createElement("textarea");
    input.rows = 3;
    input.value = val;
  } else if (field.type === "file") {
    input = document.createElement("input");
    input.type = "file";
    if (field.multiple) input.multiple = true;
    if (field.accept) input.accept = field.accept;
  } else {
    input = document.createElement("input");
    input.type = field.type || "text";
    input.value = val;
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
  }

  input.id = `field-${field.name}`;
  input.name = field.name;
  if (field.placeholder) input.placeholder = field.placeholder;
  if (field.required) input.required = true;

  wrapper.appendChild(input);
  return wrapper;
}

function renderForm(schema) {
  moduleFormEl.innerHTML = "";
  const hasAi = schema.some((f) => AI_FIELD_NAMES.has(f.name));
  btnAiSettingsEl.classList.toggle("hidden", !hasAi);

  const draft = (activeModule && formDraftsByModule[activeModule.id]) || {};
  schema
    .filter((f) => !AI_FIELD_NAMES.has(f.name))
    .forEach((field) => {
      moduleFormEl.appendChild(buildFieldEl(field, draft[field.name]));
    });

  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "btn-primary";
  submitBtn.textContent = "Buat Video";
  moduleFormEl.appendChild(submitBtn);
}

function openAiModal() {
  if (!activeModule) return;
  aiModalFieldsEl.innerHTML = "";
  const saved = aiSettingsByModule[activeModule.id] || {};
  activeModule.input_schema
    .filter((f) => AI_FIELD_NAMES.has(f.name))
    .forEach((field) => {
      aiModalFieldsEl.appendChild(buildFieldEl(field, saved[field.name]));
    });
  aiModalEl.classList.remove("hidden");
}

function saveAiModal() {
  if (!activeModule) return;
  const saved = {};
  aiModalFieldsEl.querySelectorAll("input, select").forEach((el) => {
    saved[el.name] = el.value;
  });
  aiSettingsByModule[activeModule.id] = saved;
  localStorage.setItem("vidforge_ai_settings", JSON.stringify(aiSettingsByModule));
  aiModalEl.classList.add("hidden");
}

moduleFormEl.onsubmit = async (e) => {
  e.preventDefault();
  if (!activeModule) return;

  const inputData = { ...(aiSettingsByModule[activeModule.id] || {}) };
  for (const field of activeModule.input_schema) {
    if (AI_FIELD_NAMES.has(field.name)) continue;
    const el = moduleFormEl.elements[field.name];
    if (!el) continue;
    if (field.type === "file") {
      if (el.files && el.files.length > 0) {
        const upForm = new FormData();
        for (const f of el.files) upForm.append("files", f);
        const upRes = await fetch("/api/upload", { method: "POST", body: upForm });
        const upJson = await upRes.json();
        inputData[field.name] = upJson.paths || [];
      } else {
        inputData[field.name] = [];
      }
    } else {
      inputData[field.name] = el.value;
    }
  }

  const modId = activeModule.id;
  resultsSectionEl.classList.add("hidden");
  resultsGridEl.innerHTML = "";
  statusErrorEl.classList.add("hidden");
  updateStatusUI({ status: "queued", progress: 0, stage: "Mengirim job..." });

  const submitBtn = moduleFormEl.querySelector("button[type='submit']");
  submitBtn.disabled = true;

  try {
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ module_id: modId, input_data: inputData }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.detail || "Gagal membuat job");
    }
    if (jobsByModule[modId]?.timer) clearInterval(jobsByModule[modId].timer);
    jobsByModule[modId] = { jobId: data.id, timer: null, data };
    activeQueue.unshift({ jobId: data.id, moduleId: modId, data });
    saveQueue();
    resultsSectionEl.classList.remove("hidden");
    renderLiveQueue();
    submitBtn.disabled = false;
    saveActiveJobs();
    pollModuleJob(modId, data.id);
  } catch (err) {
    updateStatusUI({
      status: "error",
      progress: 0,
      stage: "Gagal memulai job",
      error: err.message,
    });
    submitBtn.disabled = false;
  }
};

function pollModuleJob(moduleId, jobId) {
  if (jobsByModule[moduleId]?.timer) clearInterval(jobsByModule[moduleId].timer);
  const timer = setInterval(async () => {
    try {
      const res = await fetch(`/api/jobs/${jobId}`);
      if (!res.ok) {
        clearInterval(timer);
        delete jobsByModule[moduleId];
        saveActiveJobs();
        return;
      }
      const job = await res.json();
      jobsByModule[moduleId].data = job;

      const onWorkspace = !openDetailJobId && !workspaceEl.classList.contains("hidden");
      if (onWorkspace && activeModule && activeModule.id === moduleId) {
        statusBoxEl.classList.remove("hidden");
        updateStatusUI(job);
        const btn = moduleFormEl.querySelector("button[type='submit']");
        if (job.status === "queued" || job.status === "running") {
          if (btn) btn.disabled = false;
          if (job.input_data) {
            for (const [k, v] of Object.entries(job.input_data)) {
              const el = moduleFormEl.elements[k];
              if (el && !el.value && typeof v === "string") el.value = v;
            }
          }
        }
        if (job.status === "running" && job.result?.videos?.length) {
          renderResults(job.result.videos, jobId);
        }
      }

      if (job.status === "done" || job.status === "error") {
        clearInterval(timer);
        jobsByModule[moduleId].timer = null;
        saveActiveJobs();
        if (onWorkspace && activeModule && activeModule.id === moduleId) {
          const btn = moduleFormEl.querySelector("button[type='submit']");
          if (btn) btn.disabled = false;
          if (job.status === "done") renderResults(job.result?.videos || [], jobId);
        }
      }
    } catch (err) {
      clearInterval(timer);
    }
  }, 600);
  jobsByModule[moduleId].timer = timer;
}

function updateStatusUI(job) {
  statusBadgeEl.textContent = job.status;
  statusBadgeEl.className = `pill ${job.status}`;
  statusStageEl.textContent = job.stage || "";
  const isLive = activeModule && activeModule.id === "live_clipper" && (job.status === "queued" || job.status === "running");
  statusPercentEl.classList.toggle("hidden", isLive);
  progressBarEl.parentElement.classList.toggle("hidden", isLive);
  statusPercentEl.textContent = `${job.progress ?? 0}%`;
  progressBarEl.style.width = `${job.progress ?? 0}%`;

  const isRunning = job.status === "queued" || job.status === "running";

  if (job.logs && job.logs.length > 0) {
    statusLogsEl.textContent = job.logs.join("\n");
    statusLogsEl.classList.remove("hidden");
    statusLogsEl.scrollTop = statusLogsEl.scrollHeight;
  } else {
    statusLogsEl.classList.add("hidden");
  }

  if (job.error) {
    statusErrorEl.textContent = job.error;
    statusErrorEl.classList.remove("hidden");
  }
}

function renderResults(videos, jobId) {
  if (!videos.length) {
    resultsGridEl.innerHTML = "";
    btnDownloadZipEl.classList.add("hidden");
    return;
  }
  if (resultsGridEl.dataset.jobId === String(jobId) && resultsGridEl.children.length === videos.length) {
    return;
  }
  resultsGridEl.dataset.jobId = String(jobId || "");
  resultsGridEl.innerHTML = "";
  const jid = jobId || (activeModule && jobsByModule[activeModule.id]?.jobId);
  if (jid) {
    btnDownloadZipEl.href = `/api/jobs/${jid}/download-zip`;
    btnDownloadZipEl.classList.remove("hidden");
  }

  videos.forEach((v) => {
    const card = document.createElement("div");
    card.className = "video-card";
    const thumbBtn = v.thumbnail_url
      ? `<a class="btn-download" style="background:#334155" href="${v.thumbnail_url}" download="${v.filename.replace('.mp4', '_thumb.jpg')}">Download Thumbnail</a>`
      : "";
    const regenBtns = v.scenes_count
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">${Array.from(
        { length: v.scenes_count },
        (_, i) =>
          `<button type="button" class="btn-download" style="background:#475569;border:none;cursor:pointer;font-size:0.75rem;padding:4px 8px;" onclick="regenScene(${i}, this)">Regen Scene ${i + 1}</button>`
      ).join("")}</div>`
      : "";
    const ytBtn = v.youtube_url
      ? `<a class="btn-download" style="background:#16a34a;color:#fff;" href="${escapeHtml(v.youtube_url)}" target="_blank">✓ Uploaded (Buka Shorts)</a>`
      : (jid
        ? `<div style="display:flex;gap:6px;margin-top:4px;">
               <select class="yt-account" style="background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:0.82rem;">
                 <option value="akun1">Akun 1</option>
                 <option value="akun2">Akun 2</option>
                 <option value="akun3">Akun 3</option>
               </select>
               <button type="button" class="btn-download yt-upload-btn" style="flex:1;margin-top:0;background:#dc2626;color:#fff;border:none;cursor:pointer;">Upload ke YouTube</button>
             </div>`
        : "");
    const ttBtn = v.tiktok_uploaded
      ? `<span class="btn-download" style="background:#16a34a;color:#fff;">✓ Sent to TikTok Draft</span>`
      : (jid
        ? `<div style="display:flex;gap:6px;margin-top:4px;">
               <select class="tt-account" style="background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:0.82rem;">
                 <option value="akun1">Akun 1</option>
                 <option value="akun2">Akun 2</option>
                 <option value="akun3">Akun 3</option>
               </select>
               <button type="button" class="btn-download" style="flex:1;margin-top:0;background:#0f172a;color:#fff;border:1px solid var(--border);cursor:pointer;" onclick="uploadTikTok('${jid}', '${escapeHtml(v.filename)}', this)">Upload ke TikTok</button>
             </div>`
        : "");
    const isShopeeThreads = activeModule?.id === "shoope_content" || activeModule?.id === "shopee_threads" || Array.isArray(v.gallery);
    const threadsBtn = v.threads_uploaded
      ? `<span class="btn-download" style="background:#16a34a;color:#fff;margin-top:4px;">✓ Uploaded to Threads</span>`
      : (jid && isShopeeThreads
        ? `<textarea class="threads-caption-edit" rows="4" style="width:100%;margin-top:6px;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:0.8rem;resize:vertical;">${escapeHtml(v.caption || "")}</textarea>
             <div style="display:flex;gap:6px;margin-top:4px;">
               <select class="threads-account" style="background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:0.82rem;">
                 <option value="Valeriexxin" ${v.account === "Valeriexxin" ? "selected" : ""}>Valeriexxin</option>
                 <option value="Keiraxkit" ${v.account === "Keiraxkit" ? "selected" : ""}>Keiraxkit</option>
                 <option value="cheriexlim" ${v.account === "cheriexlim" ? "selected" : ""}>cheriexlim</option>
               </select>
               <button type="button" class="btn-download" style="flex:1;margin-top:0;background:#111;color:#fff;border:1px solid var(--border);cursor:pointer;" onclick="uploadThreads('${jid}', '${escapeHtml(v.filename)}', this)">Upload ke Threads</button>
             </div>
             ${v.ig_uploaded
          ? `<span class="btn-download" style="background:#16a34a;color:#fff;margin-top:4px;">✓ Uploaded to Instagram</span>`
          : `<div style="display:flex;gap:6px;margin-top:4px;">
                    <select class="aff-ig-account" style="background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:0.82rem;">
                      <option value="Valeriexxin">cheriexlim</option>
                      <option value="Keiraxkit">keiraxkit</option>
                    </select>
                    <button type="button" class="btn-download" style="flex:1;margin-top:0;background:linear-gradient(45deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888);color:#fff;border:none;cursor:pointer;" onclick="uploadAffiliateIG('${jid}', '${escapeHtml(v.filename)}', this)">Upload ke Instagram</button>
                  </div>`}
             ${v.fb_uploaded
          ? `<span class="btn-download" style="background:#16a34a;color:#fff;margin-top:4px;">✓ Uploaded to Facebook</span>`
          : `<div style="display:flex;gap:6px;margin-top:4px;">
                    <select class="aff-fb-page" style="background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:0.82rem;">
                      <option value="Fashion & Styles">Fashion &amp; Styles</option>
                      <option value="Jualan Barang Tech">Jualan Barang Tech</option>
                    </select>
                    <button type="button" class="btn-download" style="flex:1;margin-top:0;background:#1877f2;color:#fff;border:none;cursor:pointer;" onclick="uploadAffiliateFB('${jid}', '${escapeHtml(v.filename)}', this)">Upload ke Facebook</button>
                  </div>`}`
        : "");
    const hookBadge = v.hook_score
      ? `<span class="badge" style="align-self:flex-start;">Hook ${escapeHtml(v.hook_score)}/10</span>`
      : "";
    const isImage = /\.(jpe?g|png|webp|gif)$/i.test(v.filename || v.url || "");
    let mediaEl = "";
    if (Array.isArray(v.gallery) && v.gallery.length > 1) {
      const slides = v.gallery
        .map((u, idx) => {
          const isImg = /\.(jpe?g|png|webp|gif)$/i.test(u);
          const display = idx === 0 ? "block" : "none";
          return isImg
            ? `<img class="carousel-slide" src="${u}" onerror="(function(el){const w=el.closest('.carousel-wrap');el.remove();if(!w)return;const s=w.querySelectorAll('.carousel-slide');if(!s.length){w.remove();return;}s[0].style.display='block';w.dataset.idx=0;const c=w.querySelector('.carousel-count');if(c)c.textContent='1 / '+s.length;})(this)" style="display:${display};width:100%;aspect-ratio:9/16;object-fit:cover;background:#000;" />`
            : `<video class="carousel-slide" src="${u}" controls playsinline style="display:${display};width:100%;aspect-ratio:9/16;background:#000;"></video>`;
        })
        .join("");
      mediaEl = `
        <div class="carousel-wrap" data-idx="0" style="position:relative;width:100%;">
          ${slides}
          <button type="button" onclick="(function(b){const w=b.closest('.carousel-wrap');const s=w.querySelectorAll('.carousel-slide');let i=(+w.dataset.idx-1+s.length)%s.length;s.forEach((el,k)=>el.style.display=k===i?'block':'none');w.dataset.idx=i;w.querySelector('.carousel-count').textContent=(i+1)+' / '+s.length;})(this)" style="position:absolute;left:8px;top:50%;transform:translateY(-50%);background:rgba(0,0,0,0.6);color:#fff;border:none;border-radius:50%;width:32px;height:32px;cursor:pointer;">‹</button>
          <button type="button" onclick="(function(b){const w=b.closest('.carousel-wrap');const s=w.querySelectorAll('.carousel-slide');let i=(+w.dataset.idx+1)%s.length;s.forEach((el,k)=>el.style.display=k===i?'block':'none');w.dataset.idx=i;w.querySelector('.carousel-count').textContent=(i+1)+' / '+s.length;})(this)" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:rgba(0,0,0,0.6);color:#fff;border:none;border-radius:50%;width:32px;height:32px;cursor:pointer;">›</button>
          <span class="carousel-count" style="position:absolute;bottom:10px;right:10px;background:rgba(0,0,0,0.65);color:#fff;padding:2px 8px;border-radius:12px;font-size:0.75rem;">1 / ${v.gallery.length}</span>
        </div>`;
    } else {
      mediaEl = isImage
        ? `<img src="${v.url}" alt="${escapeHtml(v.title || v.filename)}" onerror="this.closest('.video-card')?.remove()" style="width:100%;aspect-ratio:9/16;object-fit:cover;background:#000;" />`
        : `<video src="${v.url}" ${v.thumbnail_url ? `poster="${v.thumbnail_url}"` : ""} controls playsinline></video>`;
    }
    if (isShopeeThreads) {
      card.style.cssText = "grid-column:1 / -1;display:grid;grid-template-columns:minmax(240px,280px) 1fr;gap:20px;padding:16px;align-items:start;";
      card.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${mediaEl}
          <a class="btn-download" href="${v.url}" download="${v.filename}" style="margin:0;text-align:center;">${isImage ? "Download Foto" : "Download Video"}</a>
        </div>
        <div class="video-meta" style="padding:0;display:flex;flex-direction:column;gap:10px;min-width:0;max-width:460px;">
          <h4 style="margin:0;font-size:1rem;line-height:1.4;">${escapeHtml(v.title || v.filename)}</h4>
          <div class="hashtags" style="margin:0;">${escapeHtml(v.hashtags || "")}</div>
          <label style="font-size:0.78rem;color:var(--muted);margin-bottom:-4px;">Teks Hook Slide 1 (maks 8 kata):</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <input type="text" class="hook-slide-text" value="${escapeHtml(v.hook_text || "")}" placeholder="Teks hook di gambar..." style="flex:1;min-width:160px;padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:0.8rem;" />
            <select class="hook-slide-style" style="background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:0.8rem;">
              <option value="warm_cream" ${v.hook_style === "warm_cream" ? "selected" : ""}>Warm Cream</option>
              <option value="dark_navy" ${v.hook_style === "dark_navy" ? "selected" : ""}>Dark Navy</option>
              <option value="sage_green" ${v.hook_style === "sage_green" ? "selected" : ""}>Sage Green</option>
              <option value="terracotta" ${v.hook_style === "terracotta" ? "selected" : ""}>Terracotta</option>
            </select>
            <button type="button" class="btn-icon" style="padding:6px 10px;font-size:0.78rem;cursor:pointer;" onclick="regenHookSlide('${jid}', this)">Buat Ulang Slide</button>
          </div>
          <label style="font-size:0.78rem;color:var(--muted);margin-bottom:-4px;">Caption (bisa diedit sebelum upload):</label>
          ${threadsBtn}
        </div>
      `;
    } else {
      card.innerHTML = `
        ${mediaEl}
        <div class="video-meta">
          ${hookBadge}
          <h4>${escapeHtml(v.title || v.filename)}</h4>
          <p>${escapeHtml(v.caption || "")}</p>
          <div class="hashtags">${escapeHtml(v.hashtags || "")}</div>
          <a class="btn-download" href="${v.url}" download="${v.filename}">${isImage ? "Download Foto" : "Download Video"}</a>
          ${thumbBtn}
          ${ytBtn}
          ${ttBtn}
          ${v.ig_uploaded
            ? `<span class="btn-download" style="background:#16a34a;color:#fff;margin-top:4px;">✓ Uploaded to Instagram</span>`
            : (jid ? `<div style="display:flex;gap:6px;margin-top:4px;">
                 <select class="ig-account" style="background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:0.82rem;">
                   <option value="akun1">Akun 1</option>
                   <option value="akun2">Akun 2</option>
                   <option value="akun3">Akun 3</option>
                 </select>
                 <button type="button" class="btn-download ig-upload-btn" style="flex:1;margin-top:0;background:linear-gradient(45deg,#f09433,#e6683c,#dc2743,#cc2366,#bc1888);color:#fff;border:none;cursor:pointer;">Upload ke Instagram</button>
               </div>` : "")}
          ${regenBtns}
        </div>
      `;
    }
    resultsGridEl.appendChild(card);
    const igUploadBtn = card.querySelector(".ig-upload-btn");
    if (igUploadBtn) {
      igUploadBtn.onclick = async () => {
        igUploadBtn.disabled = true;
        igUploadBtn.textContent = "Mengunggah ke Instagram...";
        try {
          const cap = `${v.title || ""}\n\n${v.caption || ""} ${v.hashtags || ""}`.trim();
          const acc = card.querySelector(".ig-account")?.value || "akun1";
          const res = await fetch("/api/instagram/upload", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ job_id: jid, filename: v.filename, caption: cap, account: acc }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.detail || "Gagal upload ke Instagram");
          igUploadBtn.textContent = "✓ Uploaded to Instagram";
          igUploadBtn.style.background = "#16a34a";
        } catch (err) {
          alert(err.message);
          igUploadBtn.disabled = false;
          igUploadBtn.textContent = "Upload ke Instagram";
        }
      };
    }
    const ytUploadBtn = card.querySelector(".yt-upload-btn");
    if (ytUploadBtn) {
      ytUploadBtn.onclick = () =>
        uploadShort(
          jid,
          v.filename,
          v.title || v.filename,
          `${v.caption || ""} ${v.hashtags || ""}`.trim(),
          ytUploadBtn
        );
    }
  });
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function regenScene(sceneIndex, btn) {
  if (!currentJobId) return;
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = "Regenerating...";
  try {
    const res = await fetch(`/api/jobs/${currentJobId}/regenerate-scene`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scene_index: sceneIndex }),
    });
    if (!res.ok) throw new Error("Gagal regenerate scene");
    const vid = btn.closest(".video-card").querySelector("video");
    vid.src = vid.src.split("?")[0] + "?t=" + Date.now();
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

async function showHistory() {
  document.getElementById("affiliate-dashboard-panel")?.remove();
  renderTopTabs("clippers", "history");
  document.getElementById("shopee-sheet-panel")?.remove();
  document.getElementById("shopee-history-panel")?.remove();
  localStorage.setItem("vidforge_last_view", "history");
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  document.getElementById("monitor-settings-section")?.classList.add("hidden");
  document.getElementById("channel-detail-section")?.classList.add("hidden");
  openDetailJobId = null;
  historySectionEl.classList.remove("hidden");
  document.querySelectorAll(".module-btn").forEach((b) => b.classList.remove("active"));
  document.getElementById("nav-history").classList.add("active");

  const res = await fetch("/api/jobs", { cache: "no-store" });
  const allJobs = await res.json();
  const jobs = allJobs.filter((j) => {
    const mod = String(j.module_id || j.module || j.module_name || "").toLowerCase();
    return !mod.includes("shopee") && !mod.includes("affiliate");
  });
  const totalBytes = jobs.reduce((acc, j) => acc + (j.size_bytes || 0), 0);

  historyListEl.innerHTML = jobs.length
    ? `<div class="status-box" style="margin-top:0;display:flex;justify-content:space-between;align-items:center;">
         <span>Total Job: <strong id="history-total-jobs">${jobs.length}</strong></span>
         <span>Total Penyimpanan: <strong id="history-total-bytes">${formatBytes(totalBytes)}</strong></span>
       </div>`
    : '<p class="muted">Belum ada riwayat job.</p>';

  jobs.forEach((j) => {
    const card = document.createElement("div");
    card.className = "status-box history-card";
    card.dataset.size = String(j.size_bytes || 0);
    const errHtml = j.error
      ? `<pre class="error-text" style="white-space:pre-wrap;max-height:120px;overflow:auto;background:#11131a;padding:8px;border-radius:6px;">${escapeHtml(j.error)}</pre>`
      : "";
    const openBtn = j.status === "done" && j.result?.videos?.length
      ? `<button type="button" class="btn-download" style="border:none;cursor:pointer;" onclick="openJobResult('${j.id}')">Buka Hasil</button>`
      : "";
    const src = j.input_data?.source_title || j.input_data?.url || j.input_data?.product_name || j.input_data?.topic || "";
    const titleTxt = src ? `${j.module_name} — ${src}` : j.module_name;
    card.innerHTML = `
      <div class="status-row">
        <span class="pill ${j.status}">${j.status}</span>
        <strong style="flex:1;">${escapeHtml(titleTxt)}</strong>
        <span class="pill">${formatBytes(j.size_bytes || 0)}</span>
        ${openBtn}
        <button type="button" class="btn-download" style="background:#ef4444;border:none;cursor:pointer;" onclick="deleteJob('${j.id}')">Hapus</button>
      </div>
      ${errHtml}
    `;
    historyListEl.appendChild(card);
  });
}

async function openJobResult(jobId) {
  const res = await fetch(`/api/jobs/${jobId}`);
  const job = await res.json();
  historySectionEl.classList.add("hidden");
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  openDetailJobId = jobId;
  detailTitleEl.textContent = job.title || job.module || jobId;
  updateStatusUI(job);
  renderResults(job.result?.videos || [], jobId);
  jobDetailSectionEl.classList.remove("hidden");
}

async function deleteJob(jobId, btnEl) {
  const targetEl = btnEl || window.event?.target;
  const card = targetEl?.closest?.(".history-card, .status-box, .card");
  if (card) card.remove();
  const remainingCards = historyListEl ? Array.from(historyListEl.querySelectorAll(".history-card")) : [];
  const totalJobsEl = document.getElementById("history-total-jobs");
  const totalBytesEl = document.getElementById("history-total-bytes");
  if (totalJobsEl) totalJobsEl.textContent = String(remainingCards.length);
  if (totalBytesEl) {
    const sum = remainingCards.reduce((acc, el) => acc + Number(el.dataset.size || 0), 0);
    totalBytesEl.textContent = formatBytes(sum);
  }
  await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
  activeQueue = activeQueue.filter((item) => item.jobId !== jobId);
  saveQueue();
  Object.keys(jobsByModule).forEach((m) => {
    if (jobsByModule[m]?.jobId === jobId) {
      if (jobsByModule[m].timer) clearInterval(jobsByModule[m].timer);
      delete jobsByModule[m];
    }
  });
  saveActiveJobs();
  renderLiveQueue();
  showHistory();
}

async function showSettings() {
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  historySectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  openDetailJobId = null;
  settingsSectionEl.classList.remove("hidden");
  document.querySelectorAll(".module-btn").forEach((b) => b.classList.remove("active"));
  document.getElementById("nav-settings").classList.add("active");

  const res = await fetch("/api/settings");
  const cfg = await res.json();
  settingsFormEl.innerHTML = "";

  const fields = [
    { key: "LLM_PROVIDER", label: "LLM Provider (mock / openai)" },
    { key: "LLM_API_KEY", label: "LLM API Key", type: "password" },
    { key: "LLM_BASE_URL", label: "LLM Base URL" },
    { key: "LLM_MODEL", label: "LLM Model" },
    { key: "TTS_PROVIDER", label: "TTS Provider (mock / openai)" },
    { key: "TTS_API_KEY", label: "TTS API Key", type: "password" },
    { key: "IMAGE_PROVIDER", label: "Image Provider (placeholder / openai)" },
    { key: "IMAGE_API_KEY", label: "Image API Key", type: "password" },
    { key: "FFMPEG_PATH", label: "FFmpeg Path" },
  ];

  fields.forEach((f) => {
    const div = document.createElement("div");
    div.className = "field";
    div.innerHTML = `<label>${f.label}</label><input type="${f.type || "text"}" name="${f.key}" value="${escapeHtml(cfg[f.key] || "")}" />`;
    settingsFormEl.appendChild(div);
  });

  const btn = document.createElement("button");
  btn.type = "submit";
  btn.className = "btn-primary";
  btn.textContent = "Simpan Pengaturan";
  settingsFormEl.appendChild(btn);

  settingsFormEl.onsubmit = async (e) => {
    e.preventDefault();
    const payload = {};
    new FormData(settingsFormEl).forEach((v, k) => { payload[k] = v; });
    const r = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (r.ok) alert("Pengaturan disimpan ke .env!");
  };
}

async function uploadShort(jobId, filename, title, description, btn) {
  const accSel = btn.parentElement?.querySelector(".yt-account");
  const account = accSel ? accSel.value : "akun1";
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = "Uploading...";
  try {
    const res = await fetch("/api/youtube/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, filename, title, description, privacy_status: "public", account }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal upload ke YouTube");
    btn.textContent = "Terkirim! Buka Shorts";
    btn.style.background = "#16a34a";
    btn.onclick = () => window.open(data.url, "_blank");
  } catch (err) {
    alert(err.message);
    btn.textContent = orig;
  } finally {
    btn.disabled = false;
  }
}

async function uploadTikTok(jobId, filename, btn) {
  const accSel = btn.parentElement?.querySelector(".tt-account");
  const account = accSel ? accSel.value : "akun1";
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = "Uploading...";
  try {
    const res = await fetch("/api/tiktok/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, filename, account }),
    });
    if (res.status === 401) {
      window.open(`/api/tiktok/auth?account=${encodeURIComponent(account)}`, "_blank");
      btn.textContent = orig;
      return;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal upload ke TikTok");
    btn.textContent = "✓ Sent to TikTok Draft";
    btn.style.background = "#16a34a";
  } catch (err) {
    alert(err.message);
    btn.textContent = orig;
  } finally {
    btn.disabled = false;
  }
}

async function showAnalytics() {
  document.getElementById("affiliate-dashboard-panel")?.remove();
  renderTopTabs("clippers", "dashboard");
  document.getElementById("shopee-sheet-panel")?.remove();
  document.getElementById("shopee-history-panel")?.remove();
  localStorage.setItem("vidforge_last_view", "analytics");
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  historySectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  document.getElementById("monitor-settings-section")?.classList.add("hidden");
  document.getElementById("channel-detail-section")?.classList.add("hidden");
  openDetailJobId = null;
  analyticsSectionEl.classList.remove("hidden");
  document.getElementById("monitor-settings-section")?.classList.add("hidden");
  document.getElementById("channel-detail-section")?.classList.add("hidden");
  document.querySelectorAll(".module-btn").forEach((b) => b.classList.remove("active"));
  document.getElementById("nav-analytics").classList.add("active");

  loadMonitorNotifications();
  loadConnectedAccounts();
  loadYouTubeAnalytics();
  loadTikTokAnalytics();
}

async function loadConnectedAccounts() {
  const el = document.getElementById("connected-accounts-list");
  if (!el) return;
  const ytIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="#f87171"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>`;
  const ttIcon = `<svg width="15" height="15" viewBox="0 0 24 24" fill="#38bdf8"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.73a8.19 8.19 0 0 0 4.76 1.52v-3.4a4.85 4.85 0 0 1-1-.16z"/></svg>`;
  try {
    const data = await (await fetch("/api/accounts")).json();
    const rowHtml = (icon, label, onclick) => `
      <div class="status-box" style="margin-top:0;padding:8px 12px;display:flex;align-items:center;gap:10px;cursor:pointer;" onclick="${onclick}">
        <span style="width:28px;height:28px;border-radius:50%;background:var(--surface);border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">${icon}</span>
        <strong style="flex:1;font-size:0.88rem;">${escapeHtml(label)}</strong>
        <span style="font-size:0.78rem;color:var(--accent);font-weight:600;">● Connected</span>
      </div>`;
    const ytRows = (data.youtube || []).map((a) =>
      rowHtml(ytIcon, a.label, `analyticsAccountEl.value='${escapeHtml(a.id)}';loadYouTubeAnalytics();`)
    );
    const ttRows = (data.tiktok || []).map((a) =>
      rowHtml(ttIcon, a.label, `ttAnalyticsAccountEl.value='${escapeHtml(a.id)}';loadTikTokAnalytics();`)
    );
    el.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;">
        <div style="display:flex;flex-direction:column;gap:6px;">
          <span class="sidebar-label" style="margin:0 0 2px;">YOUTUBE</span>
          <div style="display:flex;flex-direction:column;gap:6px;max-height:142px;overflow-y:auto;padding-right:4px;">
            ${ytRows.length ? ytRows.join("") : '<span class="muted" style="margin:0;">Belum ada akun</span>'}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          <span class="sidebar-label" style="margin:0 0 2px;">TIKTOK</span>
          <div style="display:flex;flex-direction:column;gap:6px;max-height:142px;overflow-y:auto;padding-right:4px;">
            ${ttRows.length ? ttRows.join("") : '<span class="muted" style="margin:0;">Belum ada akun</span>'}
          </div>
        </div>
      </div>
    `;
  } catch (_) { }
}

async function loadYouTubeAnalytics() {
  const acc = analyticsAccountEl.value || "akun1";
  analyticsContentEl.innerHTML = '<p class="muted">Memuat analitik...</p>';
  try {
    const res = await fetch(`/api/youtube/analytics?account=${encodeURIComponent(acc)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal memuat analitik");
    if (!data.channel) {
      analyticsContentEl.innerHTML = '<p class="muted">Channel tidak ditemukan.</p>';
      return;
    }
    const ch = data.channel;
    const vids = [...(data.videos || [])].sort((a, b) => b.views - a.views);
    const sumViews = vids.reduce((acc, v) => acc + (v.views || 0), 0);
    const totalViews = Math.max(ch.views || 0, sumViews);
    let html = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;">
        <div class="status-box" style="margin-top:0;"><div class="muted" style="margin:0;">Channel</div><strong>${escapeHtml(ch.title)}</strong></div>
        <div class="status-box" style="margin-top:0;"><div class="muted" style="margin:0;">Subscriber</div><strong style="color:var(--accent);font-size:1.25rem;">${ch.subscribers.toLocaleString()}</strong></div>
        <div class="status-box" style="margin-top:0;"><div class="muted" style="margin:0;">Total Views</div><strong style="color:var(--accent);font-size:1.25rem;">${totalViews.toLocaleString()}</strong></div>
        <div class="status-box" style="margin-top:0;"><div class="muted" style="margin:0;">Total Video</div><strong style="font-size:1.25rem;">${ch.videos_count.toLocaleString()}</strong></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:225px;overflow-y:auto;padding-right:4px;">
    `;
    vids.forEach((v) => {
      html += `
        <div class="status-box" style="margin-top:0;padding:10px 12px;">
          <div class="status-row" style="margin-bottom:0;">
            <strong style="flex:1;">${escapeHtml(v.title)}</strong>
            <span class="pill">${v.views.toLocaleString()} views</span>
            <span class="pill">${v.likes.toLocaleString()} likes</span>
            <span class="pill">${v.comments.toLocaleString()} comments</span>
            <a class="btn-icon" href="${escapeHtml(v.url)}" target="_blank" style="text-decoration:none;">Buka</a>
          </div>
        </div>
      `;
    });
    html += `</div>`;
    analyticsContentEl.innerHTML = html;
  } catch (err) {
    analyticsContentEl.innerHTML = `<pre class="error-text">${escapeHtml(err.message)}</pre>`;
  }
}

function filterAnalytics(q) {
  const term = (q || "").toLowerCase();
  document.querySelectorAll(".analytics-item").forEach((el) => {
    el.classList.toggle("hidden", !el.dataset.title.includes(term));
  });
}

async function loadTikTokAnalytics() {
  const acc = ttAnalyticsAccountEl.value || "akun1";
  ttAnalyticsContentEl.innerHTML = '<p class="muted">Memuat analitik TikTok...</p>';
  try {
    const res = await fetch(`/api/tiktok/analytics?account=${encodeURIComponent(acc)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal memuat analitik TikTok");
    if (!data.connected) {
      ttAnalyticsContentEl.innerHTML = `<p class="muted">Akun TikTok belum login.</p>`;
      return;
    }
    const vids = [...(data.videos || [])].sort((a, b) => b.views - a.views);
    if (!vids.length) {
      ttAnalyticsContentEl.innerHTML = `<p class="muted">Belum ada video di akun ini.</p>`;
      return;
    }
    let html = `<div style="display:flex;flex-direction:column;gap:8px;max-height:225px;overflow-y:auto;padding-right:4px;">`;
    vids.forEach((v) => {
      html += `
        <div class="status-box" style="margin-top:0;padding:10px 12px;">
          <div class="status-row" style="margin-bottom:0;">
            <strong style="flex:1;">${escapeHtml(v.title)}</strong>
            <span class="pill">${v.views.toLocaleString()} views</span>
            <span class="pill">${v.likes.toLocaleString()} likes</span>
            <span class="pill">${v.comments.toLocaleString()} comments</span>
            <a class="btn-icon" href="${escapeHtml(v.url)}" target="_blank" style="text-decoration:none;">Buka</a>
          </div>
        </div>
      `;
    });
    html += `</div>`;
    ttAnalyticsContentEl.innerHTML = html;
  } catch (err) {
    ttAnalyticsContentEl.innerHTML = `<pre class="error-text">${escapeHtml(err.message)}</pre>`;
  }
}

async function showSchedule() {
  document.getElementById("affiliate-dashboard-panel")?.remove();
  renderTopTabs("clippers", "schedule");
  document.getElementById("shopee-sheet-panel")?.remove();
  document.getElementById("shopee-history-panel")?.remove();
  localStorage.setItem("vidforge_last_view", "schedule");
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  historySectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  openDetailJobId = null;
  scheduleSectionEl.classList.remove("hidden");
  document.querySelectorAll(".module-btn").forEach((b) => b.classList.remove("active"));
  document.getElementById("nav-schedule").classList.add("active");

  const cfg = await (await fetch("/api/schedule")).json();
  window._scheduleCfg = cfg;
  const channels = cfg.channels || [];
  const chCards = channels.length
    ? channels.map((c, idx) => `
        <div class="status-box" style="margin-top:0;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;border-radius:10px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:0.9rem;">${escapeHtml(c.handle)}</strong>
            <span class="pill">${escapeHtml(c.layout || "blur")}</span>
            <span class="pill">${c.num_clips || 3} klip</span>
            <span class="pill">${c.duration || 40}s</span>
          </div>
          <button type="button" class="btn-icon" title="Hapus channel" style="padding:5px 10px;font-size:0.82rem;color:#f87171;border-color:rgba(248,113,113,0.3);" onclick="removeScheduleChannel(${idx})">✕ Hapus</button>
        </div>
      `).join("")
    : '<p class="muted" style="margin:0;">Belum ada channel terjadwal.</p>';

  scheduleContentEl.innerHTML = `
    <div class="status-box" style="margin-top:0;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;border-radius:10px;">
      <div>
        <span class="pill ${cfg.enabled ? "done" : ""}" style="margin-right:8px;">${cfg.enabled ? "● Aktif" : "Nonaktif"}</span>
        <span class="muted" style="font-size:0.84rem;">Terakhir jalan: ${cfg.last_run || "Belum pernah"}</span>
        <div class="muted" style="font-size:0.76rem;margin-top:4px;">Jika ada video baru, job otomatis dibuat dan bisa dipantau di <strong>YouTube Clips → Antrean Job</strong> &amp; <strong>Riwayat</strong>.</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:6px;background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:4px 10px;">
          <label for="sch-interval" class="muted" style="font-size:0.82rem;margin:0;white-space:nowrap;">Interval:</label>
          <input id="sch-interval" type="number" min="1" max="24" value="${cfg.interval_hours || 6}" style="width:48px;padding:2px 4px;text-align:center;border:none;background:transparent;color:var(--text);font-weight:600;" onchange="saveScheduleInterval()" />
          <span class="muted" style="font-size:0.82rem;">jam</span>
        </div>
        <button type="button" class="btn-icon" style="padding:6px 12px;" onclick="toggleSchedule(${!cfg.enabled})">${cfg.enabled ? "Matikan" : "Aktifkan"}</button>
      </div>
    </div>

    <div class="status-box" style="margin-top:0;padding:14px;border-radius:10px;">
      <strong style="display:block;font-size:0.9rem;margin-bottom:10px;">Tambah Channel Jadwal</strong>
      <div style="display:grid;grid-template-columns:2fr 1.2fr 1fr 1fr;gap:10px;align-items:end;">
        <div class="field" style="margin:0;">
          <label style="font-size:0.78rem;">Channel (@handle)</label>
          <input id="sch-add-handle" type="text" placeholder="@WindahBasudara" style="height:38px;" />
        </div>
        <div class="field" style="margin:0;">
          <label style="font-size:0.78rem;">Layout</label>
          <select id="sch-add-layout" style="height:38px;">
            <option value="blur">Blur</option>
            <option value="crop">Crop</option>
            <option value="full">Full</option>
            <option value="split">Split Game</option>
          </select>
        </div>
        <div class="field" style="margin:0;">
          <label style="font-size:0.78rem;">Jumlah Klip</label>
          <input id="sch-add-clips" type="number" min="1" max="10" value="3" style="height:38px;" />
        </div>
        <div class="field" style="margin:0;">
          <label style="font-size:0.78rem;">Durasi (dtk)</label>
          <input id="sch-add-dur" type="number" min="10" max="180" value="40" style="height:38px;" />
        </div>
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:10px;">
        <button type="button" class="btn-primary" style="padding:8px 18px;" onclick="addScheduleChannel()">+ Tambah Channel</button>
      </div>
    </div>

    <div style="display:flex;flex-direction:column;gap:8px;">
      ${chCards}
    </div>
  `;
}

async function saveScheduleInterval() {
  const interval_hours = parseInt(document.getElementById("sch-interval").value || "6", 10);
  const cfg = window._scheduleCfg || {};
  await fetch("/api/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: !!cfg.enabled, interval_hours, channels: cfg.channels || [] }),
  });
  showSchedule();
}

async function addScheduleChannel() {
  const handle = document.getElementById("sch-add-handle").value.trim();
  if (!handle) return;
  const layout = document.getElementById("sch-add-layout").value || "blur";
  const num_clips = parseInt(document.getElementById("sch-add-clips").value || "3", 10);
  const duration = parseInt(document.getElementById("sch-add-dur").value || "40", 10);
  const cfg = window._scheduleCfg || {};
  const channels = [...(cfg.channels || []), { handle, layout, num_clips, duration }];
  await fetch("/api/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: !!cfg.enabled, interval_hours: cfg.interval_hours || 6, channels }),
  });
  showSchedule();
}

async function removeScheduleChannel(idx) {
  const cfg = window._scheduleCfg || {};
  const channels = (cfg.channels || []).filter((_, i) => i !== idx);
  await fetch("/api/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: !!cfg.enabled, interval_hours: cfg.interval_hours || 6, channels }),
  });
  showSchedule();
}

async function toggleSchedule(enable) {
  await fetch("/api/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: enable }),
  });
  showSchedule();
}

async function saveScheduleForm(enabled) {
  const interval_hours = parseInt(document.getElementById("sch-interval").value || "6", 10);
  const raw = document.getElementById("sch-channels").value.trim().split("\n");
  const channels = raw.filter(Boolean).map((line) => {
    const [handle, layout = "blur", clips = "3", dur = "40"] = line.split("|").map((s) => s.trim());
    return {
      handle,
      layout,
      num_clips: parseInt(clips, 10) || 3,
      duration: parseInt(dur, 10) || 40,
    };
  });
  await fetch("/api/schedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled, interval_hours, channels }),
  });
  alert("Jadwal disimpan!");
  showSchedule();
}

let _lastNotifIds = new Set();

function isWithin7Days(dateStr) {
  if (!dateStr) return false;
  const d = new Date(String(dateStr).slice(0, 10));
  if (Number.isNaN(d.getTime())) return false;
  return Date.now() - d.getTime() <= 7 * 86400000;
}

async function loadMonitorNotifications(triggerDesktop = false) {
  try {
    const [res, cfgRes] = await Promise.all([
      fetch("/api/monitor/notifications", { cache: "no-store" }),
      fetch("/api/monitor/settings", { cache: "no-store" }),
    ]);
    if (!res.ok) return;
    const data = await res.json();
    const cfg = cfgRes.ok ? await cfgRes.json() : { channels: [] };
    const chListEl = document.getElementById("dashboard-channel-list");
    const listEl = document.getElementById("monitor-notifications-list");
    const badgeEl = document.getElementById("monitor-unread-badge");
    const navBadgeEl = document.getElementById("nav-dashboard-badge");
    const unread = data.unread || 0;

    if (badgeEl) {
      badgeEl.textContent = String(unread);
      badgeEl.style.display = unread > 0 ? "inline-block" : "none";
    }
    if (navBadgeEl) {
      navBadgeEl.textContent = String(unread);
      navBadgeEl.style.display = unread > 0 ? "inline-block" : "none";
    }

    const notifs = data.notifications || [];
    if (chListEl) {
      const channels = cfg.channels || [];
      if (!channels.length) {
        chListEl.innerHTML = "";
      } else {
        chListEl.innerHTML = "";
        channels.forEach((ch) => {
          const latest =
            notifs.find((n) => n.channel === ch.channel && n.type === "live") ||
            notifs.find((n) => n.channel === ch.channel);
          const row = document.createElement("div");
          const isLive = latest?.type === "live";
          const isNew = latest && !isLive && isWithin7Days(latest.created_at);
          const accent = isLive ? "#ef4444" : isNew ? "#22c55e" : "var(--border)";
          const dotColor = isLive ? "#ef4444" : isNew ? "#22c55e" : (ch.enabled ? "#64748b" : "#334155");
          const initial = escapeHtml((ch.channel.replace(/^@/, "")[0] || "C").toUpperCase());
          const statusLabel = isLive ? "● LIVE" : isNew ? "Baru" : (ch.enabled ? "Pantau" : "Off");
          const pillCls = isLive ? "live-badge" : isNew ? "done" : "";
          const dotCls = isLive ? "live-dot" : "";
          const titleTip = latest ? escapeHtml(latest.title) : "Belum ada update terbaru";
          const actions = latest
            ? `<a href="${escapeHtml(latest.url)}" target="_blank" title="Buka di YouTube" class="btn-icon" style="text-decoration:none;padding:4px 8px;font-size:0.78rem;border-radius:6px;" onclick="event.stopPropagation()">↗</a>
               <button type="button" title="${isLive ? "Proses di Live Clipper" : "Proses di YouTube Clips"}" class="btn-download" style="border:none;cursor:pointer;padding:4px 9px;font-size:0.78rem;border-radius:6px;" onclick="event.stopPropagation();useNotifInClips('${escapeHtml(latest.url)}', ${isLive})">▶</button>`
            : "";
          row.className = "status-box";
          row.style.cssText = `margin-top:0;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-left:3px solid ${accent};border-radius:10px;cursor:pointer;transition:transform .15s ease;`;
          row.onclick = () => openChannelNotifs(ch.channel);
          row.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;" title="${titleTip}">
              <div style="position:relative;width:32px;height:32px;border-radius:50%;background:var(--surface-2);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.85rem;flex-shrink:0;">
                ${initial}
                <span class="${dotCls}" style="position:absolute;bottom:-1px;right:-1px;width:9px;height:9px;border-radius:50%;background:${dotColor};border:2px solid var(--surface);"></span>
              </div>
              <div style="min-width:0;flex:1;">
                <div style="display:flex;align-items:center;gap:6px;">
                  <strong style="font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(ch.channel)}</strong>
                  <span class="pill ${pillCls}" style="font-size:0.68rem;padding:1px 6px;">${statusLabel}</span>
                </div>
                <div class="muted" style="font-size:0.75rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${titleTip}</div>
              </div>
            </div>
            <div style="display:flex;gap:5px;flex-shrink:0;">${actions}</div>
          `;
          chListEl.appendChild(row);
        });
      }
    }
    if (triggerDesktop && "Notification" in window && Notification.permission === "granted") {
      notifs.forEach((n) => {
        if (!n.read && !_lastNotifIds.has(n.id)) {
          const tag = n.type === "live" ? "LIVE" : "Video Baru";
          new Notification(`${tag}: ${n.channel}`, { body: n.title });
        }
      });
    }
    notifs.forEach((n) => _lastNotifIds.add(n.id));

    window._latestMonitorNotifs = notifs;
  } catch (_) { }
}

window.openChannelNotifs = function (channelName) {
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  historySectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  document.getElementById("monitor-settings-section")?.classList.add("hidden");
  document.getElementById("channel-detail-section")?.classList.remove("hidden");
  document.getElementById("channel-detail-title").textContent = channelName;

  const listEl = document.getElementById("channel-detail-list");
  const rawItems = (window._latestMonitorNotifs || []).filter(
    (n) => n.channel === channelName && (n.type === "live" || isWithin7Days(n.created_at))
  );
  const seenKeys = new Set();
  const items = rawItems.filter((n) => {
    const key = `${n.type}:${n.video_id || n.url || n.title}`;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  }).sort((a, b) => {
    if (a.type === "live" && b.type !== "live") return -1;
    if (b.type === "live" && a.type !== "live") return 1;
    return String(b.created_at || "").localeCompare(String(a.created_at || ""));
  });
  if (!items.length) {
    listEl.innerHTML = '<p class="muted" style="margin:0;">Belum ada video baru atau live dari channel ini.</p>';
    return;
  }
  const processedUrls = new Set();
  const processedIds = new Set();
  (typeof jobs !== "undefined" ? jobs : []).forEach((j) => {
    const u = j.input_data?.url || j.input_data?.youtube_url || "";
    if (!u) return;
    processedUrls.add(u);
    const m = u.match(/(?:v=|youtu\.be\/|\/live\/|\/shorts\/)([A-Za-z0-9_-]{11})/);
    if (m) processedIds.add(m[1]);
  });

  listEl.innerHTML = "";
  items.forEach((n) => {
    const row = document.createElement("div");
    row.className = "status-box";
    row.style.cssText = "margin-top:0;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;";
    const isLive = n.type === "live";
    const isStream = n.type === "stream";
    const isRecent = isWithin7Days(n.created_at);
    const isProcessed = processedUrls.has(n.url) || (n.video_id && processedIds.has(n.video_id));
    const typeLabel = isLive ? "● LIVE" : isStream ? "STREAM" : (isRecent ? "VIDEO TERBARU" : "VIDEO");
    const pillClass = isLive ? "live-badge" : isStream ? "stream-badge" : (isRecent ? "done" : "");
    const doneBadge = isProcessed
      ? `<span class="pill done" style="background:#16a34a;color:#fff;">✓ Sudah Diproses</span>`
      : `<span class="pill" style="opacity:0.65;">Belum Diproses</span>`;
    row.innerHTML = `
      <div style="flex:1;min-width:220px;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
          <span class="pill ${pillClass}">${typeLabel}</span>
          ${doneBadge}
          <span class="muted" style="font-size:0.75rem;">${escapeHtml(String(n.created_at || "").slice(0, 10))}</span>
        </div>
        <div style="font-size:0.88rem;">${escapeHtml(n.title)}</div>
      </div>
      <div style="display:flex;gap:6px;">
        <a href="${escapeHtml(n.url)}" target="_blank" class="btn-icon" style="text-decoration:none;padding:5px 10px;">Buka</a>
        <button type="button" class="btn-download" style="border:none;cursor:pointer;padding:5px 10px;" onclick="useNotifInClips('${escapeHtml(n.url)}', ${isLive})">Proses</button>
      </div>
    `;
    listEl.appendChild(row);
  });
};

document.getElementById("btn-back-from-channel")?.addEventListener("click", showAnalytics);

window.useNotifInClips = function (url, isLive = false) {
  const modId = isLive ? "live_clipper" : "youtube_clips";
  try {
    const drafts = JSON.parse(localStorage.getItem("vidforge_drafts") || "{}");
    drafts[modId] = { ...(drafts[modId] || {}), url };
    localStorage.setItem("vidforge_drafts", JSON.stringify(drafts));
  } catch (_) { }
  selectModule(modId);
  const fill = () => {
    const urlInput = moduleFormEl?.elements?.["url"] || moduleFormEl?.querySelector("input");
    if (urlInput) {
      urlInput.value = url;
      urlInput.dispatchEvent(new Event("input", { bubbles: true }));
      urlInput.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  fill();
  setTimeout(fill, 100);
};

let _monitorChannels = [];
let _monitorInterval = 5;

function resetMonitorForm() {
  document.getElementById("mon-edit-id").value = "";
  document.getElementById("mon-channel-input").value = "";
  document.getElementById("mon-ch-video").checked = true;
  document.getElementById("mon-ch-live").checked = true;
  document.getElementById("mon-ch-enabled").checked = true;
  document.getElementById("mon-submit-btn").textContent = "+ Tambah Channel";
  document.getElementById("mon-cancel-edit-btn").classList.add("hidden");
}

function renderMonitorChannelList() {
  const listEl = document.getElementById("mon-channel-list");
  if (!listEl) return;
  if (!_monitorChannels.length) {
    listEl.innerHTML = '<p class="muted" style="margin:0;">Belum ada channel target. Tambahkan melalui form di atas.</p>';
    return;
  }
  listEl.innerHTML = "";
  _monitorChannels.forEach((ch) => {
    const row = document.createElement("div");
    row.className = "status-box";
    row.style.cssText = "margin-top:0;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;";
    const badges = [
      ch.enabled ? '<span class="pill done">Aktif</span>' : '<span class="pill">Nonaktif</span>',
      ch.notify_new_video ? '<span class="pill">Video Baru</span>' : "",
      ch.notify_live ? '<span class="pill">Live</span>' : "",
    ].filter(Boolean).join(" ");
    row.innerHTML = `
      <div style="flex:1;min-width:200px;">
        <div style="font-weight:600;font-size:0.92rem;margin-bottom:4px;">${escapeHtml(ch.channel)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">${badges}</div>
      </div>
      <div style="display:flex;gap:6px;">
        <button type="button" class="btn-icon" style="padding:5px 10px;" onclick="editMonitorChannel('${ch.id}')">Edit</button>
        <button type="button" class="btn-danger" style="padding:5px 10px;" onclick="deleteMonitorChannel('${ch.id}')">Hapus</button>
      </div>
    `;
    listEl.appendChild(row);
  });
}

async function persistMonitorSettings(msg = "Tersimpan!") {
  const interval = parseInt(document.getElementById("mon-interval")?.value, 10) || _monitorInterval || 5;
  _monitorInterval = interval;
  const res = await fetch("/api/monitor/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      enabled: true,
      interval_minutes: interval,
      channels: _monitorChannels,
    }),
  });
  const cfg = await res.json();
  _monitorChannels = cfg.channels || [];
  renderMonitorChannelList();
  const statusEl = document.getElementById("mon-save-status");
  if (statusEl) statusEl.textContent = msg;
  fetch("/api/monitor/check", { method: "POST" })
    .then(() => loadMonitorNotifications(true))
    .catch(() => { });
}

window.editMonitorChannel = function (id) {
  const ch = _monitorChannels.find((c) => c.id === id);
  if (!ch) return;
  document.getElementById("mon-edit-id").value = ch.id;
  document.getElementById("mon-channel-input").value = ch.channel;
  document.getElementById("mon-ch-video").checked = !!ch.notify_new_video;
  document.getElementById("mon-ch-live").checked = !!ch.notify_live;
  document.getElementById("mon-ch-enabled").checked = !!ch.enabled;
  document.getElementById("mon-submit-btn").textContent = "Simpan Perubahan";
  document.getElementById("mon-cancel-edit-btn").classList.remove("hidden");
  document.getElementById("mon-channel-input").focus();
};

window.deleteMonitorChannel = async function (id) {
  _monitorChannels = _monitorChannels.filter((c) => c.id !== id);
  await persistMonitorSettings("Channel dihapus!");
};

async function openMonitorSettings() {
  workspaceEl.classList.add("hidden");
  resultsSectionEl.classList.add("hidden");
  historySectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  document.getElementById("monitor-settings-section")?.classList.remove("hidden");

  const res = await fetch("/api/monitor/settings", { cache: "no-store" });
  const cfg = await res.json();
  _monitorChannels = cfg.channels || [];
  _monitorInterval = cfg.interval_minutes || 5;
  document.getElementById("mon-interval").value = _monitorInterval;
  document.getElementById("mon-save-status").textContent = "";
  resetMonitorForm();
  renderMonitorChannelList();
}

document.getElementById("btn-open-monitor-settings")?.addEventListener("click", openMonitorSettings);
document.getElementById("btn-back-dashboard")?.addEventListener("click", showAnalytics);
document.getElementById("mon-cancel-edit-btn")?.addEventListener("click", resetMonitorForm);
document.getElementById("mon-interval")?.addEventListener("change", () => persistMonitorSettings("Interval diperbarui!"));

document.getElementById("monitor-settings-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = document.getElementById("mon-edit-id").value;
  const channel = document.getElementById("mon-channel-input").value.trim();
  if (!channel) return;
  const entry = {
    id: editId || Math.random().toString(36).slice(2, 10),
    channel,
    notify_new_video: document.getElementById("mon-ch-video").checked,
    notify_live: document.getElementById("mon-ch-live").checked,
    enabled: document.getElementById("mon-ch-enabled").checked,
  };
  if (editId) {
    _monitorChannels = _monitorChannels.map((c) => (c.id === editId ? entry : c));
  } else {
    _monitorChannels.push(entry);
  }
  await persistMonitorSettings(editId ? "Channel diperbarui!" : "Channel ditambahkan!");
  resetMonitorForm();
});

document.getElementById("btn-enable-browser-notif")?.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    alert("Browser tidak mendukung Desktop Notification.");
    return;
  }
  const perm = await Notification.requestPermission();
  alert(perm === "granted" ? "Notifikasi Desktop/Browser aktif!" : "Izin notifikasi ditolak.");
});

document.getElementById("btn-monitor-check")?.addEventListener("click", async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = "Mengecek...";
  try {
    await fetch("/api/monitor/check", { method: "POST" });
    await loadMonitorNotifications(true);
  } finally {
    btn.disabled = false;
    btn.textContent = "Cek Sekarang";
  }
});

document.getElementById("btn-monitor-read")?.addEventListener("click", async () => {
  await fetch("/api/monitor/notifications/read", { method: "POST" });
  loadMonitorNotifications(false);
});

document.getElementById("btn-monitor-clear")?.addEventListener("click", async () => {
  await fetch("/api/monitor/notifications", { method: "DELETE" });
  loadMonitorNotifications(false);
});

setInterval(() => loadMonitorNotifications(true), 30000);

async function syncQueueFromServer() {
  try {
    const res = await fetch("/api/jobs", { cache: "no-store" });
    if (!res.ok) return;
    const jobs = await res.json();
    const byId = new Map(activeQueue.map((item) => [item.jobId, item]));
    jobs.slice(0, 30).forEach((j) => {
      const modId = j.module_name || j.module;
      const existing = byId.get(j.id);
      if (existing) {
        existing.data = j;
        existing.moduleId = modId || existing.moduleId;
      } else if (j.status === "queued" || j.status === "running" || j.status === "done") {
        activeQueue.push({ jobId: j.id, moduleId: modId, data: j });
      }
      if ((j.status === "queued" || j.status === "running") && modId && !jobsByModule[modId]?.timer) {
        jobsByModule[modId] = { jobId: j.id, timer: null, data: j };
        pollModuleJob(modId, j.id);
      }
    });
    saveQueue();
    renderLiveQueue();
  } catch (_) { }
}

document.getElementById("btn-mobile-menu")?.addEventListener("click", () => {
  document.querySelector(".sidebar")?.classList.toggle("open");
});
document.querySelector(".sidebar")?.addEventListener("click", (e) => {
  if (e.target.closest(".module-btn")) {
    document.querySelector(".sidebar")?.classList.remove("open");
  }
});

init();
syncQueueFromServer();
loadMonitorNotifications(false);

window.uploadThreads = async function (jobId, filename, btn) {
  const row = btn.closest("div");
  const meta = btn.closest(".video-meta");
  const account = row?.querySelector(".threads-account")?.value || "Valeriexxin";
  const caption = meta?.querySelector(".threads-caption-edit")?.value;
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Uploading...";
  try {
    const res = await fetch("/api/threads/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, filename, account, caption }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Upload gagal");
    btn.outerHTML = `<span class="btn-download" style="flex:1;margin-top:0;background:#16a34a;color:#fff;text-align:center;">✓ Uploaded (${escapeHtml(account)})</span>`;
  } catch (err) {
    let errBox = meta?.querySelector(".threads-err-box");
    if (!errBox && meta) {
      errBox = document.createElement("div");
      errBox.className = "threads-err-box";
      errBox.style.cssText = "margin-top:6px;padding:8px;border-radius:6px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.35);color:#fca5a5;font-size:0.75rem;word-break:break-word;user-select:text;";
      meta.appendChild(errBox);
    }
    if (errBox) errBox.textContent = "Threads upload gagal: " + err.message;
    btn.disabled = false;
    btn.textContent = origText;
  }
};

function renderShopeeSheetPanel(moduleId) {
  document.getElementById("shopee-history-panel")?.remove();
  const existing = document.getElementById("shopee-sheet-panel");
  if (existing) existing.remove();

  if (moduleId !== "shoope_content" && moduleId !== "shopee_threads") {
    const subBtn = moduleFormEl?.querySelector('button[type="submit"]');
    if (subBtn) subBtn.textContent = "Buat Video";
    if (moduleFormEl) moduleFormEl.onsubmit = null;
    const subBtn2 = moduleFormEl?.querySelector('button[type="submit"]');
  if (subBtn2) subBtn2.textContent = "Generate";
  if (moduleFormEl) {
    moduleFormEl.onsubmit = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const url = (moduleFormEl.elements["shopee_url"]?.value || "").trim();
      if (!url) return;
      const sep = url.includes("#") ? "&" : "#";
      window.open(`${url}${sep}kidtz_url=${encodeURIComponent(url)}`, "_blank");
    };
  }
  workspaceEl.classList.remove("hidden");
    workspaceEl.style.removeProperty("grid-template-columns");
    if (moduleFormEl) moduleFormEl.classList.remove("hidden");
    if (resultsSectionEl) {
      resultsSectionEl.classList.remove("hidden");
      resultsSectionEl.style.display = "";
      resultsSectionEl.style.gridColumn = "";
      resultsSectionEl.classList.remove("hidden");
      resultsSectionEl.style.removeProperty("display");
      resultsSectionEl.style.maxHeight = "";
      resultsSectionEl.style.overflowY = "";
    }
    return;
  }

  const subBtn2 = moduleFormEl?.querySelector('button[type="submit"]');
  if (subBtn2) subBtn2.textContent = "Generate";
  if (moduleFormEl) {
    moduleFormEl.onsubmit = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const url = (moduleFormEl.elements["shopee_url"]?.value || "").trim();
      if (!url) return;
      const sep = url.includes("#") ? "&" : "#";
      window.open(`${url}${sep}kidtz_url=${encodeURIComponent(url)}`, "_blank");
    };
  }
  workspaceEl.classList.remove("hidden");
  workspaceEl.style.removeProperty("grid-template-columns");
  if (moduleFormEl) moduleFormEl.classList.remove("hidden");
  if (resultsSectionEl) {
    resultsSectionEl.classList.remove("hidden");
    resultsSectionEl.style.setProperty("display", "block", "important");
    resultsSectionEl.style.gridColumn = "1 / -1";
    resultsSectionEl.style.maxHeight = "calc(100vh - 370px)";
    resultsSectionEl.style.minHeight = "220px";
    resultsSectionEl.style.overflowY = "auto";
    if (typeof renderJobs === "function") renderJobs();
  }

  const panel = document.createElement("div");
  panel.id = "shopee-sheet-panel";
  panel.className = "panel";
  panel.style.cssText = "width:100%;height:100%;min-height:360px;max-height:420px;padding:16px;display:flex;flex-direction:column;";
  workspaceEl.parentElement.insertBefore(panel, resultsSectionEl);

  panel.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-shrink:0;">
      <div style="display:flex;align-items:center;gap:8px;">
        <strong style="font-size:0.95rem;">Produk Baru <span id="shopee-new-count" style="color:var(--muted);font-weight:400;font-size:0.82rem;"></span></strong>
        <button type="button" id="reload-shopee-sheet-btn" class="btn-icon" title="Sync Google Sheets" style="padding:2px 7px;font-size:0.75rem;cursor:pointer;">↻</button>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <input type="file" id="shopee-csv-input" accept=".csv" style="display:none;" />
        <button type="button" id="shopee-import-csv-btn" class="btn-icon" style="margin:0;padding:5px 10px;font-size:0.78rem;cursor:pointer;">Import CSV</button>
        <button type="button" id="shopee-batch-btn" class="btn-download" style="margin:0;padding:5px 12px;font-size:0.78rem;font-weight:600;cursor:pointer;">Proses Semua</button>
      </div>
    </div>
    <div id="shopee-sheet-grid" style="width:100%;display:flex;flex-direction:column;gap:8px;overflow-y:auto;padding-right:4px;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat daftar produk...</div>
    </div>
  `;
  document.getElementById("reload-shopee-sheet-btn")?.addEventListener("click", loadShopeeSheetItems);
  const csvBtn = document.getElementById("shopee-import-csv-btn");
  const csvInput = document.getElementById("shopee-csv-input");
  if (csvBtn && csvInput) {
    csvBtn.onclick = () => csvInput.click();
    csvInput.onchange = async () => {
      const f = csvInput.files?.[0];
      if (!f) return;
      csvBtn.disabled = true;
      csvBtn.textContent = "Importing...";
      try {
        const fd = new FormData();
        fd.append("file", f);
        const r = await fetch("/api/affiliate/sheet/import-csv", { method: "POST", body: fd });
        const d = await r.json();
        if (!r.ok) throw new Error(d.detail || "Gagal import");
        alert(`Berhasil import ${d.imported} produk ke Google Sheets!`);
        loadShopeeSheetItems();
      } catch (err) {
        alert("Import gagal: " + err.message);
      } finally {
        csvInput.value = "";
        csvBtn.disabled = false;
        csvBtn.textContent = "Import CSV";
      }
    };
  }
  loadShopeeSheetItems();
}

async function loadShopeeSheetItems() {
  const grid = document.getElementById("shopee-sheet-grid");
  if (!grid) return;
  grid.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Memuat daftar produk...</div>`;
  try {
    const res = await fetch(`/api/shopee-threads/sheet?t=${Date.now()}`, { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal memuat sheet");
    const items = (data.items || []).filter(
      (item) => (item.status_product || "").trim().toLowerCase() === "new"
    );
    const countEl = document.getElementById("shopee-new-count");
    if (countEl) countEl.textContent = `(${items.length})`;
    if (!items.length) {
      grid.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Tidak ada produk dengan status "new" di sheet.</div>`;
      return;
    }
    grid.innerHTML = "";
    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "job-card";
      card.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:14px;";
      const pill = (txt, bg, color) =>
        `<span style="font-size:0.71rem;font-weight:500;padding:2px 8px;border-radius:6px;background:${bg};color:${color};">${txt}</span>`;
      const badges = [
        item.commission ? pill(`Komisi ${escapeHtml(item.commission)}${item.commission_rate ? ` (${escapeHtml(item.commission_rate)})` : ""}`, "rgba(34,197,94,0.16)", "#86efac") : "",
        item.price ? pill(escapeHtml(item.price), "rgba(59,130,246,0.16)", "#93c5fd") : "",
        item.sales ? pill(`Terjual ${escapeHtml(item.sales)}`, "rgba(245,158,11,0.16)", "#fcd34d") : "",
        item.shop_name ? pill(escapeHtml(item.shop_name), "rgba(255,255,255,0.08)", "#cbd5e1") : "",
        item.topic_tag ? pill(escapeHtml(item.topic_tag), "rgba(168,85,247,0.16)", "#d8b4fe") : "",
      ].filter(Boolean).join("");
      card.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:6px;min-width:0;flex:1;">
          <div style="font-size:0.85rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.product_name || item.url)}</div>
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">${badges}</div>
        </div>
        <button type="button" class="btn-download sheet-gen-btn" style="margin:0;padding:6px 14px;font-size:0.78rem;font-weight:600;cursor:pointer;flex-shrink:0;">Proses</button>
      `;
      card.querySelector(".sheet-gen-btn").onclick = () => {
        if (item.url) {
          const sep = item.url.includes("#") ? "&" : "#";
          window.open(`${item.url}${sep}kidtz_url=${encodeURIComponent(item.url)}`, "_blank");
        }
      };
      grid.appendChild(card);
    });
    const batchBtn = document.getElementById("shopee-batch-btn");
    if (batchBtn) {
      batchBtn.onclick = async () => {
        const btns = Array.from(grid.querySelectorAll(".sheet-gen-btn"));
        batchBtn.disabled = true;
        batchBtn.textContent = `Memproses (${btns.length})...`;
        for (const b of btns) {
          b.click();
          await new Promise((r) => setTimeout(r, 400));
        }
        batchBtn.disabled = false;
        batchBtn.textContent = "Proses Semua";
      };
    }
  } catch (err) {
    grid.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
  }
}

async function showShopeeHistory() {
  localStorage.setItem("vidforge_last_view", "shopee_history");
  document.querySelectorAll(".module-btn").forEach((b) => b.classList.remove("active"));
  document.getElementById("nav-shopee-history")?.classList.add("active");
  workspaceEl.classList.add("hidden");
  if (resultsSectionEl) {
    resultsSectionEl.classList.add("hidden");
    resultsSectionEl.style.display = "none";
  }
  historySectionEl.classList.add("hidden");
  analyticsSectionEl.classList.add("hidden");
  scheduleSectionEl.classList.add("hidden");
  jobDetailSectionEl.classList.add("hidden");
  document.getElementById("monitor-settings-section")?.classList.add("hidden");
  document.getElementById("channel-detail-section")?.classList.add("hidden");
  document.getElementById("shopee-sheet-panel")?.remove();

  let panel = document.getElementById("shopee-history-panel");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "shopee-history-panel";
    panel.className = "panel";
    panel.style.cssText = "grid-column:1 / -1;width:100%;height:calc(100vh - 48px);padding:18px;display:flex;flex-direction:column;gap:12px;";
    workspaceEl.parentElement.appendChild(panel);
  }
  panel.classList.remove("hidden");
  panel.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0;">
      <strong style="font-size:1rem;">Riwayat Affiliate</strong>
    </div>
    <div id="shopee-history-list" style="display:flex;flex-direction:column;gap:8px;flex:1;overflow-y:auto;padding-right:4px;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat history...</div>
    </div>
  `;

  const listEl = document.getElementById("shopee-history-list");
  try {
    const jobsRes = await fetch("/api/jobs", { cache: "no-store" });
    const allJobs = jobsRes.ok ? await jobsRes.json() : [];
    const shopeeJobs = allJobs.filter((j) => {
      const mod = String(j.module_id || j.module || j.module_name || "").toLowerCase();
      return mod.includes("shopee") || mod.includes("shoope") || mod.includes("affiliate");
    });
    const totalBytes = shopeeJobs.reduce((acc, j) => acc + (j.size_bytes || 0), 0);

    listEl.innerHTML = `
      <div class="status-box" style="margin-top:0;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <span>Total Job Affiliate: <strong id="aff-hist-jobs">${shopeeJobs.length}</strong></span>
        <span>Total Penyimpanan: <strong id="aff-hist-bytes">${formatBytes(totalBytes)}</strong></span>
      </div>
    `;
    if (!shopeeJobs.length) {
      listEl.innerHTML += `<div style="color:var(--muted);font-size:0.85rem;">Belum ada riwayat job affiliate.</div>`;
      return;
    }
    shopeeJobs.forEach((j) => {
      const row = document.createElement("div");
      row.className = "job-card";
      row.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px;";
      const title = j.result?.videos?.[0]?.title || j.input_data?.url || j.id;
      const statusBadge = `<span class="pill ${j.status === "done" ? "done" : "error"}">${escapeHtml(String(j.status || "").toUpperCase())}</span>`;
      const openBtn = j.status === "done" && j.result?.videos?.length
        ? `<button type="button" class="btn-download" style="margin:0;padding:5px 12px;font-size:0.78rem;border:none;cursor:pointer;" onclick="document.getElementById('shopee-history-panel')?.remove();openJobDetail('${j.id}')">Buka Hasil</button>`
        : "";
      row.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
          ${statusBadge}
          <div style="font-size:0.86rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(title)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
          <span class="muted" style="font-size:0.78rem;">${formatBytes(j.size_bytes || 0)}</span>
          ${openBtn}
          <button type="button" class="btn-download aff-del-job" style="margin:0;padding:5px 12px;font-size:0.78rem;background:#ef4444;border:none;cursor:pointer;">Hapus</button>
        </div>
      `;
      row.querySelector(".aff-del-job").onclick = async () => {
        await fetch(`/api/jobs/${j.id}`, { method: "DELETE" });
        showShopeeHistory();
      };
      listEl.appendChild(row);
    });
  } catch (err) {
    listEl.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
  }
}

window.uploadAffiliateIG = async function (jobId, filename, btn) {
  const row = btn.closest("div");
  const meta = btn.closest(".video-meta");
  const account = row?.querySelector(".aff-ig-account")?.value || "Valeriexxin";
  const caption = meta?.querySelector(".threads-caption-edit")?.value;
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Uploading...";
  try {
    const res = await fetch("/api/affiliate/instagram/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, filename, account, caption }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Upload gagal");
    btn.outerHTML = `<span class="btn-download" style="flex:1;margin-top:0;background:#16a34a;color:#fff;text-align:center;">✓ Uploaded to IG</span>`;
  } catch (err) {
    let errBox = meta?.querySelector(".ig-err-box");
    if (!errBox && meta) {
      errBox = document.createElement("div");
      errBox.className = "ig-err-box";
      errBox.style.cssText = "margin-top:6px;padding:8px;border-radius:6px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.35);color:#fca5a5;font-size:0.75rem;word-break:break-word;user-select:text;";
      meta.appendChild(errBox);
    }
    if (errBox) errBox.textContent = "Instagram upload gagal: " + err.message;
    else alert("Instagram upload gagal: " + err.message);
    btn.disabled = false;
    btn.textContent = origText;
  }
};

window.uploadAffiliateFB = async function (jobId, filename, btn) {
  const row = btn.closest("div");
  const meta = btn.closest(".video-meta");
  const account = row?.querySelector(".aff-fb-page")?.value || "Fashion & Styles";
  const caption = meta?.querySelector(".threads-caption-edit")?.value;
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Uploading...";
  try {
    const res = await fetch("/api/affiliate/facebook/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, filename, account, caption }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Upload gagal");
    btn.outerHTML = `<span class="btn-download" style="flex:1;margin-top:0;background:#16a34a;color:#fff;text-align:center;">✓ Uploaded to FB</span>`;
  } catch (err) {
    let errBox = meta?.querySelector(".fb-err-box");
    if (!errBox && meta) {
      errBox = document.createElement("div");
      errBox.className = "fb-err-box";
      errBox.style.cssText = "margin-top:6px;padding:8px;border-radius:6px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.35);color:#fca5a5;font-size:0.75rem;word-break:break-word;user-select:text;";
      meta.appendChild(errBox);
    }
    if (errBox) errBox.textContent = "Facebook upload gagal: " + err.message;
    btn.disabled = false;
    btn.textContent = origText;
  }
};

async function openFacebookPageManager(pageKey, pageTitle) {
  const panel = document.getElementById("affiliate-dashboard-panel");
  if (!panel) return;
  panel.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;">
      <button type="button" id="fb-mgr-back" class="btn-icon" style="padding:6px 12px;cursor:pointer;">← Kembali</button>
      <strong style="font-size:1rem;">Manage Content: ${escapeHtml(pageTitle)}</strong>
    </div>
    <div id="fb-mgr-list" style="display:flex;flex-direction:column;gap:10px;max-height:70vh;overflow-y:auto;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat postingan...</div>
    </div>
  `;
  document.getElementById("fb-mgr-back").onclick = showAffiliateDashboard;

  const listEl = document.getElementById("fb-mgr-list");
  try {
    const res = await fetch(`/api/affiliate/facebook/posts?page_name=${encodeURIComponent(pageKey)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal memuat postingan");
    const posts = data.posts || [];
    if (!posts.length) {
      listEl.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Belum ada postingan di Page ini.</div>`;
      return;
    }
    listEl.innerHTML = "";
    posts.forEach((post) => {
      const row = document.createElement("div");
      row.className = "job-card";
      row.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:12px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;";
      const thumb = post.full_picture ? `<img src="${escapeHtml(post.full_picture)}" style="width:56px;height:56px;object-fit:cover;border-radius:8px;flex-shrink:0;" />` : "";
      row.innerHTML = `
        <div style="display:flex;gap:10px;min-width:0;flex:1;">
          ${thumb}
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
              <span style="font-size:0.75rem;color:var(--muted);">${escapeHtml(String(post.created_time || "").slice(0, 10))}</span>
              <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(244,63,94,0.16);color:#fda4af;">Likes ${post.likes?.summary?.total_count ?? 0}</span>
              <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(59,130,246,0.16);color:#93c5fd;">Comments ${post.comments?.summary?.total_count ?? 0}</span>
              <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(34,197,94,0.16);color:#86efac;">Shares ${post.shares?.count ?? 0}</span>
            </div>
            <div class="fb-post-msg" style="font-size:0.85rem;white-space:pre-wrap;word-break:break-word;">${escapeHtml(post.message || "(Tanpa caption)")}</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button type="button" class="btn-icon fb-edit-btn" style="padding:5px 10px;font-size:0.78rem;cursor:pointer;">Edit</button>
          <button type="button" class="btn-icon fb-del-btn" style="padding:5px 10px;font-size:0.78rem;cursor:pointer;color:#fca5a5;border-color:rgba(239,68,68,0.4);">Hapus</button>
        </div>
      `;
      row.querySelector(".fb-edit-btn").onclick = () => {
        const msgEl = row.querySelector(".fb-post-msg");
        if (!msgEl || row.querySelector(".fb-inline-edit")) return;
        const wrap = document.createElement("div");
        wrap.className = "fb-inline-edit";
        wrap.style.cssText = "margin-top:6px;display:flex;flex-direction:column;gap:6px;";
        wrap.innerHTML = `
          <textarea rows="5" style="width:100%;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:0.84rem;resize:vertical;">${escapeHtml(post.message || "")}</textarea>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn-download fb-save-btn" style="margin:0;padding:5px 14px;font-size:0.78rem;cursor:pointer;">Simpan</button>
            <button type="button" class="btn-icon fb-cancel-btn" style="padding:5px 12px;font-size:0.78rem;cursor:pointer;">Batal</button>
          </div>
        `;
        msgEl.style.display = "none";
        msgEl.parentElement.appendChild(wrap);
        wrap.querySelector(".fb-cancel-btn").onclick = () => {
          wrap.remove();
          msgEl.style.display = "";
        };
        wrap.querySelector(".fb-save-btn").onclick = async () => {
          const nextMsg = wrap.querySelector("textarea").value;
          const saveBtn = wrap.querySelector(".fb-save-btn");
          saveBtn.disabled = true;
          saveBtn.textContent = "Menyimpan...";
          try {
            const r = await fetch(`/api/affiliate/facebook/posts/${encodeURIComponent(post.id)}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ page_name: pageKey, message: nextMsg }),
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d.detail || "Gagal update");
            post.message = nextMsg;
            msgEl.textContent = nextMsg || "(Tanpa caption)";
            wrap.remove();
            msgEl.style.display = "";
          } catch (err) {
            alert("Edit gagal: " + err.message);
            saveBtn.disabled = false;
            saveBtn.textContent = "Simpan";
          }
        };
      };
      row.querySelector(".fb-del-btn").onclick = async () => {
        if (!confirm("Hapus postingan ini dari Facebook Page?")) return;
        try {
          const r = await fetch(`/api/affiliate/facebook/posts/${encodeURIComponent(post.id)}?page_name=${encodeURIComponent(pageKey)}`, { method: "DELETE" });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || "Gagal hapus");
          row.remove();
        } catch (err) {
          alert("Hapus gagal: " + err.message);
        }
      };
      listEl.appendChild(row);
    });
  } catch (err) {
    listEl.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
  }
}

async function openInstagramAccountViewer(accountKey, accountTitle) {
  const panel = document.getElementById("affiliate-dashboard-panel");
  if (!panel) return;
  panel.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
      <div style="display:flex;align-items:center;gap:12px;">
        <button type="button" id="ig-mgr-back" class="btn-icon" style="padding:6px 12px;cursor:pointer;">← Kembali</button>
        <strong style="font-size:1rem;">Konten Instagram: ${escapeHtml(accountTitle)}</strong>
      </div>
      <span style="font-size:0.75rem;color:var(--muted);">*Edit/Hapus hanya bisa dari aplikasi Instagram</span>
    </div>
    <div id="ig-mgr-list" style="display:flex;flex-direction:column;gap:10px;max-height:70vh;overflow-y:auto;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat postingan...</div>
    </div>
  `;
  document.getElementById("ig-mgr-back").onclick = showAffiliateDashboard;

  const listEl = document.getElementById("ig-mgr-list");
  try {
    const res = await fetch(`/api/affiliate/instagram/posts?account=${encodeURIComponent(accountKey)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal memuat postingan");
    const posts = data.posts || [];
    if (!posts.length) {
      listEl.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Belum ada postingan di akun ini.</div>`;
      return;
    }
    listEl.innerHTML = "";
    posts.forEach((post) => {
      const row = document.createElement("div");
      row.className = "job-card";
      row.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:12px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;";
      const thumbUrl = post.thumbnail_url || (post.media_type !== "VIDEO" ? post.media_url : "");
      const thumb = thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" style="width:56px;height:56px;object-fit:cover;border-radius:8px;flex-shrink:0;" />` : "";
      row.innerHTML = `
        <div style="display:flex;gap:10px;min-width:0;flex:1;">
          ${thumb}
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
              <span style="font-size:0.75rem;color:var(--muted);">${escapeHtml(String(post.timestamp || "").slice(0, 10))} • ${escapeHtml(post.media_type || "")}</span>
              <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(244,63,94,0.16);color:#fda4af;">Likes ${post.like_count ?? 0}</span>
              <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(59,130,246,0.16);color:#93c5fd;">Comments ${post.comments_count ?? 0}</span>
            </div>
            <div style="font-size:0.85rem;white-space:pre-wrap;word-break:break-word;">${escapeHtml(post.caption || "(Tanpa caption)")}</div>
          </div>
        </div>
        ${post.permalink ? `<a href="${escapeHtml(post.permalink)}" target="_blank" class="btn-icon" style="padding:5px 10px;font-size:0.78rem;text-decoration:none;flex-shrink:0;">Buka di IG</a>` : ""}
      `;
      listEl.appendChild(row);
    });
  } catch (err) {
    listEl.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
  }
}

async function openThreadsAccountViewer(accountKey, accountTitle) {
  const panel = document.getElementById("affiliate-dashboard-panel");
  if (!panel) return;
  panel.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;">
      <button type="button" id="th-mgr-back" class="btn-icon" style="padding:6px 12px;cursor:pointer;">← Kembali</button>
      <strong style="font-size:1rem;">Konten Threads: ${escapeHtml(accountTitle)}</strong>
    </div>
    <div id="th-mgr-list" style="display:flex;flex-direction:column;gap:10px;max-height:70vh;overflow-y:auto;">
      <div style="color:var(--muted);font-size:0.85rem;">Memuat postingan...</div>
    </div>
  `;
  document.getElementById("th-mgr-back").onclick = showAffiliateDashboard;

  const listEl = document.getElementById("th-mgr-list");
  try {
    const res = await fetch(`/api/affiliate/threads/posts?account=${encodeURIComponent(accountKey)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal memuat postingan");
    const posts = data.posts || [];
    if (!posts.length) {
      listEl.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Belum ada postingan di akun ini.</div>`;
      return;
    }
    listEl.innerHTML = "";
    posts.forEach((post) => {
      const row = document.createElement("div");
      row.className = "job-card";
      row.style.cssText = "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;padding:12px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;";
      row.innerHTML = `
        <div style="min-width:0;flex:1;">
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
            <span style="font-size:0.75rem;color:var(--muted);">${escapeHtml(String(post.timestamp || "").slice(0, 10))} • ${escapeHtml(post.media_type || "")}</span>
            <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(168,85,247,0.16);color:#d8b4fe;">Views ${post.views ?? 0}</span>
            <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(244,63,94,0.16);color:#fda4af;">Likes ${post.likes ?? 0}</span>
            <span style="font-size:0.7rem;padding:1px 7px;border-radius:6px;background:rgba(59,130,246,0.16);color:#93c5fd;">Replies ${post.replies ?? 0}</span>
          </div>
          <div style="font-size:0.85rem;white-space:pre-wrap;word-break:break-word;">${escapeHtml(post.text || "(Tanpa teks)")}</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          ${post.permalink ? `<a href="${escapeHtml(post.permalink)}" target="_blank" class="btn-icon" style="padding:5px 10px;font-size:0.78rem;text-decoration:none;">Buka</a>` : ""}
          <button type="button" class="btn-icon th-del-btn" style="padding:5px 10px;font-size:0.78rem;cursor:pointer;color:#fca5a5;border-color:rgba(239,68,68,0.4);">Hapus</button>
        </div>
      `;
      row.querySelector(".th-del-btn").onclick = async () => {
        if (!confirm("Hapus postingan ini dari Threads?")) return;
        try {
          const r = await fetch(`/api/affiliate/threads/posts/${encodeURIComponent(post.id)}?account=${encodeURIComponent(accountKey)}`, { method: "DELETE" });
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || "Gagal hapus");
          row.remove();
        } catch (err) {
          alert("Hapus gagal: " + err.message);
        }
      };
      listEl.appendChild(row);
    });
  } catch (err) {
    listEl.innerHTML = `<div style="color:#ef4444;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
  }
}

window.regenHookSlide = async function (jobId, btn) {
  const card = btn.closest(".video-card");
  const hookText = card?.querySelector(".hook-slide-text")?.value || "";
  const style = card?.querySelector(".hook-slide-style")?.value || "warm_cream";
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Membuat...";
  try {
    const res = await fetch("/api/affiliate/hook-slide/regenerate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, hook_text: hookText, style }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Gagal buat ulang slide");
    if (typeof openJobDetail === "function") openJobDetail(jobId);
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
};
