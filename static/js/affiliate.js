function renderShopeeSheetPanel(moduleId) {
  document.getElementById("shopee-history-panel")?.remove();
  const existing = document.getElementById("shopee-sheet-panel");
  if (existing) existing.remove();

  if (moduleId !== "shoope_content" && moduleId !== "shopee_threads") {
    const subBtn = moduleFormEl?.querySelector('button[type="submit"]');
    if (subBtn) subBtn.textContent = "Buat Video";
    const subBtn2 = moduleFormEl?.querySelector('button[type="submit"]');
  if (subBtn2) subBtn2.textContent = "Generate";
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
  try {
    const savedTemp = JSON.parse(localStorage.getItem("kidtz_temp_shopee_jobs") || "[]").filter((t) => Date.now() - t.ts < 60000);
    localStorage.setItem("kidtz_temp_shopee_jobs", JSON.stringify(savedTemp));
    if (typeof activeQueue !== "undefined" && typeof renderLiveQueue === "function" && savedTemp.length) {
      savedTemp.forEach((t) => {
        if (!activeQueue.some((q) => q.jobId === t.id)) {
          activeQueue.push({
            jobId: t.id,
            moduleId: "shoope_content",
            data: { id: t.id, module: "shoope_content", status: "running", progress: 15, message: "Membuka Shopee & mengambil media...", title: t.title },
          });
        }
      });
      renderLiveQueue();
    }
  } catch {}
  grid.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Memuat daftar produk...</div>`;
  try {
    const [res, histRes] = await Promise.all([
      fetch(`/api/shopee-threads/sheet?t=${Date.now()}`, { cache: "no-store" }),
      fetch(`/api/affiliate/posted-history?t=${Date.now()}`, { cache: "no-store" }).catch(() => null),
    ]);
    const data = await res.json();
    const histData = histRes && histRes.ok ? await histRes.json().catch(() => ({})) : {};
    const postedMap = histData.posted || {};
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
      const postedAccounts = Object.entries(postedMap)
        .filter(([, list]) => Array.isArray(list) && list.some((k) => k === item.url || k === item.product_name || (item.item_id && k.includes(item.item_id))))
        .map(([acc]) => acc);
      const badges = [
        item.score !== undefined ? pill(`Skor ${escapeHtml(String(item.score))}`, "rgba(163,230,53,0.18)", "#a3e635") : "",
        postedAccounts.length ? pill(`Sudah diposting (${escapeHtml(postedAccounts.join(", "))})`, "rgba(239,68,68,0.18)", "#fca5a5") : "",
        item.commission ? pill(`Komisi ${escapeHtml(item.commission)}${item.commission_rate ? ` (${escapeHtml(item.commission_rate)})` : ""}`, "rgba(34,197,94,0.16)", "#86efac") : "",
        item.price ? pill(escapeHtml(item.price), "rgba(59,130,246,0.16)", "#93c5fd") : "",
        item.sales ? pill(`Terjual ${escapeHtml(item.sales)}`, "rgba(245,158,11,0.16)", "#fcd34d") : "",
        item.shop_name ? pill(escapeHtml(item.shop_name), "rgba(255,255,255,0.08)", "#cbd5e1") : "",
        item.topic_tag ? pill(escapeHtml(item.topic_tag), "rgba(168,85,247,0.16)", "#d8b4fe") : "",
      ].filter(Boolean).join("");
      card.innerHTML = `
        <input type="checkbox" class="sheet-select-cb" style="width:16px;height:16px;cursor:pointer;flex-shrink:0;accent-color:var(--accent,#a3e635);" />
        <div style="display:flex;flex-direction:column;gap:6px;min-width:0;flex:1;">
          <div style="font-size:0.85rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.product_name || item.url)}</div>
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">${badges}</div>
        </div>
        <button type="button" class="btn-download sheet-gen-btn" style="margin:0;padding:6px 14px;font-size:0.78rem;font-weight:600;cursor:pointer;flex-shrink:0;">Proses</button>
      `;
      card.querySelector(".sheet-gen-btn").onclick = () => {
        if (item.url) {
          if (typeof activeQueue !== "undefined" && typeof renderLiveQueue === "function") {
            const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            try {
              const savedTemp = JSON.parse(localStorage.getItem("kidtz_temp_shopee_jobs") || "[]").filter((t) => Date.now() - t.ts < 60000);
              savedTemp.push({ id: tempId, title: item.product_name || item.url, ts: Date.now() });
              localStorage.setItem("kidtz_temp_shopee_jobs", JSON.stringify(savedTemp));
            } catch {}
            activeQueue.push({
              jobId: tempId,
              moduleId: "shoope_content",
              data: {
                id: tempId,
                module: "shoope_content",
                status: "running",
                progress: 15,
                message: "Membuka Shopee & mengambil media...",
                title: item.product_name || item.url,
              },
            });
            renderLiveQueue();
            setTimeout(() => {
              const idx = activeQueue.findIndex((q) => q.jobId === tempId);
              if (idx !== -1) {
                activeQueue.splice(idx, 1);
                renderLiveQueue();
              }
            }, 45000);
          }
          const sep = item.url.includes("#") ? "&" : "#";
          window.open(`${item.url}${sep}kidtz_url=${encodeURIComponent(item.url)}&kidtz_api=${encodeURIComponent(window.location.origin)}`, "_blank");
          window.focus();
        }
      };
      grid.appendChild(card);
    });
    const batchBtn = document.getElementById("shopee-batch-btn");
    if (batchBtn) {
      if (!document.getElementById("shopee-top10-btn")) {
        const top10Btn = document.createElement("button");
        top10Btn.id = "shopee-top10-btn";
        top10Btn.type = "button";
        top10Btn.className = "btn-icon";
        top10Btn.style.cssText = "padding:6px 12px;font-size:0.78rem;cursor:pointer;";
        top10Btn.textContent = "Pilih Top 10";
        top10Btn.onclick = () => {
          const cbs = Array.from(grid.querySelectorAll(".sheet-select-cb"));
          cbs.forEach((cb, i) => { cb.checked = i < 10; });
        };
        batchBtn.before(top10Btn);
      }
      batchBtn.onclick = async () => {
        const checkedCards = Array.from(grid.querySelectorAll(".job-card")).filter((c) => c.querySelector(".sheet-select-cb")?.checked);
        const btns = checkedCards.length
          ? checkedCards.map((c) => c.querySelector(".sheet-gen-btn")).filter(Boolean)
          : Array.from(grid.querySelectorAll(".sheet-gen-btn"));
        const allCards = Array.from(grid.querySelectorAll(".job-card"));
        batchBtn.disabled = true;
        let workerWin = null;
        for (let i = 0; i < btns.length; i++) {
          batchBtn.textContent = `Memproses ${i + 1}/${btns.length}...`;
          const card = btns[i].closest(".job-card");
          const idx = allCards.indexOf(card);
          const item = items[idx];
          if (item?.url) {
            const sep = item.url.includes("#") ? "&" : "#";
            const targetUrl = `${item.url}${sep}kidtz_url=${encodeURIComponent(item.url)}&kidtz_api=${encodeURIComponent(window.location.origin)}`;
            if (i === 0) {
              workerWin = window.open(targetUrl, "kidtz_shopee_worker");
            } else if (workerWin && !workerWin.closed) {
              workerWin.location.href = targetUrl;
            } else {
              workerWin = window.open(targetUrl, "kidtz_shopee_worker");
            }
          }
          if (i < btns.length - 1) {
            await new Promise((r) => setTimeout(r, 8000));
          }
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
      <button type="button" id="fb-mgr-back" class="btn-icon" style="padding:6px 12px;cursor:pointer;">â† Kembali</button>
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
        <button type="button" id="ig-mgr-back" class="btn-icon" style="padding:6px 12px;cursor:pointer;">â† Kembali</button>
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
      <button type="button" id="th-mgr-back" class="btn-icon" style="padding:6px 12px;cursor:pointer;">â† Kembali</button>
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

async function uploadAffiliateFBReels(jobId, filename, btn) {
  const meta = btn.closest(".video-meta");
  const account = meta?.querySelector(".aff-fb-page")?.value || "Fashion & Styles";
  const caption = meta?.querySelector(".threads-caption-input")?.value;
  btn.disabled = true;
  btn.textContent = "Mengupload Reels...";
  try {
    const res = await fetch("/api/affiliate/facebook/upload-reels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, filename, account, caption }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Upload FB Reels gagal");
    btn.textContent = `Reels Terupload (${account})`;
  } catch (err) {
    alert(`FB Reels upload gagal: ${err.message}`);
    btn.disabled = false;
    btn.textContent = "Upload ke FB Reels";
  }
}

async function previewAffiliateFBReels(jobId, filename, btn) {
  const card = btn.closest(".fb-reels-preview-card");
  const wrap = card?.querySelector(".fb-reels-video-wrap");
  btn.disabled = true;
  let pct = 5;
  btn.textContent = `Merender ${pct}%...`;
  if (wrap) {
    wrap.innerHTML = `<div style="color:var(--muted);font-size:0.8rem;text-align:center;padding:12px;">Merender Reels... <strong>${pct}%</strong></div>`;
  }
  const timer = setInterval(() => {
    if (pct < 90) {
      pct += Math.max(2, Math.floor((92 - pct) / 6));
      btn.textContent = `Merender ${pct}%...`;
      if (wrap) {
        wrap.innerHTML = `<div style="color:var(--muted);font-size:0.8rem;text-align:center;padding:12px;">Merender Reels... <strong>${pct}%</strong></div>`;
      }
    }
  }, 500);
  try {
    const res = await fetch("/api/affiliate/facebook/preview-reels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: jobId, filename, account: "Fashion & Styles" }),
    });
    const data = await res.json();
    clearInterval(timer);
    if (!res.ok) throw new Error(data.detail || "Gagal merender preview Reels");
    if (wrap && data.url) {
      wrap.innerHTML = `<video src="${data.url}?t=${Date.now()}" controls style="width:100%;height:100%;object-fit:contain;"></video>`;
    }
    btn.textContent = "Render Ulang";
    btn.disabled = false;
  } catch (err) {
    clearInterval(timer);
    alert(`Preview Reels gagal: ${err.message}`);
    btn.disabled = false;
    btn.textContent = "Render Ulang";
  }
}
