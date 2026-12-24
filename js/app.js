// SPDX-License-Identifier: LicenseRef-MITNC-1.0
// Copyright (c) 2026 ha0c9

/* 书架与路由：按分类加载 book.js，封面只在当前分类渲染。
   可分享链接：#/分类id 打开某一类；#/分类id/故事id 打开某一本。 */
(function () {
  var booksByPath = {};
  var categories = [];
  var currentCategoryId = null;
  var loadedPaths = {};
  var domReady = false;
  var catalogReady = false;
  var toastTimer = null;

  var CATEGORY_KEY = "pinyinBook.shelfCategory";
  var SITE_TITLE = "点读绘本屋";

  /* 每本书的 book.js 调用此函数完成注册。
     利用 document.currentScript 推断该书所在目录，用于解析图片相对路径。 */
  window.registerBook = function (data) {
    var src = document.currentScript ? document.currentScript.getAttribute("src") : "";
    data.basePath = src.slice(0, src.lastIndexOf("/") + 1);
    data.scriptPath = src;

    var err = validateBook(data);
    if (err) {
      console.error("[点读绘本屋] 故事《" + (data.title || data.id) + "》数据有误：" + err);
    }
    booksByPath[src] = data;
  };

  function validateBook(data) {
    if (!data.id || !data.title) return "缺少 id 或 title";
    if (!Array.isArray(data.pages) || data.pages.length === 0) return "缺少 pages";
    var isEn = data.lang === "en";
    for (var i = 0; i < data.pages.length; i++) {
      var p = data.pages[i];
      if (isEn) {
        if (!Array.isArray(p.words) || p.words.length === 0) {
          return "第 " + (i + 1) + " 页缺少 words";
        }
        for (var w = 0; w < p.words.length; w++) {
          if (!p.words[w] || typeof p.words[w].en !== "string" || !p.words[w].en) {
            return "第 " + (i + 1) + " 页 words[" + w + "] 缺少 en";
          }
        }
      } else {
        var chars = Array.from(p.text || "");
        if (!Array.isArray(p.pinyin) || p.pinyin.length !== chars.length) {
          return "第 " + (i + 1) + " 页 pinyin 数组长度(" +
            (p.pinyin ? p.pinyin.length : 0) + ")与文字字数(" + chars.length + ")不一致";
        }
      }
    }
    return null;
  }

  function normalizeCatalog(catalog) {
    if (!Array.isArray(catalog) || catalog.length === 0) return [];
    if (typeof catalog[0] === "string") {
      return [{ id: "all", name: "全部故事", hint: "点一本书开始阅读吧！", books: catalog }];
    }
    return catalog.map(function (c, i) {
      return {
        id: c.id || ("cat-" + i),
        name: c.name || "未分组",
        hint: c.hint || "",
        books: c.books || [],
        links: c.links || []
      };
    });
  }

  /* books/index.js 调用：分类清单 */
  window.loadBooks = function (catalog) {
    categories = normalizeCatalog(catalog);
    catalogReady = true;
    if (domReady) initShelf();
  };

  function getCategory(id) {
    for (var i = 0; i < categories.length; i++) {
      if (categories[i].id === id) return categories[i];
    }
    return null;
  }

  function bookIdFromPath(path) {
    var m = String(path || "").match(/books\/([^/]+)\//);
    return m ? m[1] : "";
  }

  function findBookEntry(bookId) {
    if (!bookId) return null;
    for (var i = 0; i < categories.length; i++) {
      var cat = categories[i];
      for (var j = 0; j < cat.books.length; j++) {
        var path = cat.books[j];
        if (bookIdFromPath(path) === bookId) return { cat: cat, path: path };
      }
    }
    return null;
  }

  function routeHash(catId, bookId) {
    var h = "#/" + encodeURIComponent(catId);
    if (bookId) h += "/" + encodeURIComponent(bookId);
    return h;
  }

  function parseRoute() {
    var raw = (location.hash || "").replace(/^#/, "");
    if (raw.charAt(0) === "/") raw = raw.slice(1);
    var parts = raw.split("/").filter(Boolean).map(function (p) {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    });
    if (!parts.length) return { catId: null, bookId: null };

    if (getCategory(parts[0])) {
      return { catId: parts[0], bookId: parts[1] || null };
    }
    var found = findBookEntry(parts[0]);
    if (found) return { catId: found.cat.id, bookId: parts[0] };
    return { catId: null, bookId: null };
  }

  function shareUrl(catId, bookId) {
    var base = location.href.replace(/#.*$/, "");
    return base + routeHash(catId, bookId);
  }

  function showToast(msg) {
    var el = document.getElementById("copy-toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("show");
    }, 1800);
  }

  function copyText(text, okMsg) {
    function done() { showToast(okMsg || "链接已复制"); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        done();
      } catch (e) {
        showToast("请从地址栏复制链接");
      }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
  }

  function loadCategoryScripts(cat, done) {
    if (!cat) { done(); return; }
    var pending = 0;
    var finished = false;

    function check() {
      if (finished) return;
      if (pending === 0) {
        finished = true;
        done();
      }
    }

    (cat.books || []).forEach(function (path) {
      if (loadedPaths[path]) return;
      loadedPaths[path] = true;
      pending++;
      var s = document.createElement("script");
      s.src = path;
      s.onload = s.onerror = function () {
        pending--;
        check();
      };
      document.body.appendChild(s);
    });
    check();
  }

  /* ---- 视图切换 ---- */
  function showShelfView() {
    document.getElementById("reader-view").classList.add("hidden");
    document.getElementById("shelf-view").classList.remove("hidden");
    window.Reader.close();
  }

  function openBook(book) {
    document.getElementById("shelf-view").classList.add("hidden");
    document.getElementById("reader-view").classList.remove("hidden");
    window.Reader.open(book);
  }

  function setDocumentTitle(cat, book) {
    if (book) {
      document.title = book.title + " · " + SITE_TITLE;
    } else if (cat) {
      document.title = cat.name + " · " + SITE_TITLE;
    } else {
      document.title = SITE_TITLE;
    }
  }

  /* ---- 分类栏 ---- */
  function renderCategoryBar() {
    var bar = document.getElementById("category-bar");
    bar.innerHTML = "";
    categories.forEach(function (cat) {
      var btn = document.createElement("a");
      btn.href = routeHash(cat.id);
      btn.className = "category-chip";
      btn.dataset.id = cat.id;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", cat.id === currentCategoryId ? "true" : "false");
      btn.textContent = cat.name;
      btn.title = "打开「" + cat.name + "」分类";
      bar.appendChild(btn);
    });
  }

  function updateChipState() {
    var chips = document.querySelectorAll(".category-chip");
    chips.forEach(function (chip) {
      var on = chip.dataset.id === currentCategoryId;
      chip.classList.toggle("selected", on);
      chip.setAttribute("aria-selected", on ? "true" : "false");
      chip.tabIndex = on ? 0 : -1;
    });
  }

  function updateHint(cat) {
    var hint = document.getElementById("shelf-hint");
    if (!hint) return;
    hint.textContent = (cat && cat.hint) || "点一本书开始阅读吧！不认识的字，点一下就有拼音哦。";
  }

  function clearCoverLoads(grid) {
    var imgs = grid.querySelectorAll("img");
    for (var i = 0; i < imgs.length; i++) {
      imgs[i].onload = null;
      imgs[i].onerror = null;
      imgs[i].removeAttribute("src");
    }
    grid.innerHTML = "";
  }

  function renderSkeleton(grid, count) {
    grid.innerHTML = "";
    for (var i = 0; i < count; i++) {
      var sk = document.createElement("div");
      sk.className = "book-card-skeleton";
      sk.setAttribute("aria-hidden", "true");
      grid.appendChild(sk);
    }
  }

  function appendLinkCard(grid, link) {
    var card = document.createElement("a");
    card.className = "book-card";
    card.href = link.href;
    card.setAttribute("aria-label", (link.title || "") + "，打开后可以打印");

    var coverWrap = document.createElement("div");
    coverWrap.className = "card-cover";
    if (link.cover) {
      var img = document.createElement("img");
      img.alt = link.title || "";
      img.decoding = "async";
      img.draggable = false;
      img.className = "is-loading";
      img.onload = function () { img.classList.remove("is-loading"); };
      img.onerror = function () {
        img.removeAttribute("src");
        coverWrap.classList.add("no-cover");
      };
      img.src = link.cover;
      coverWrap.appendChild(img);
    } else {
      coverWrap.classList.add("no-cover");
    }
    card.appendChild(coverWrap);

    var title = document.createElement("div");
    title.className = "card-title";
    title.textContent = link.title || "学习卡片";
    card.appendChild(title);

    var meta = document.createElement("div");
    meta.className = "card-meta";
    meta.textContent = link.meta || "可打印";
    card.appendChild(meta);

    grid.appendChild(card);
  }

  function renderShelf(cat) {
    var grid = document.getElementById("shelf-grid");
    clearCoverLoads(grid);

    var books = (cat && cat.books) || [];
    var links = (cat && cat.links) || [];
    if (!cat || (books.length === 0 && links.length === 0)) {
      grid.innerHTML = '<p class="shelf-empty">这一架还是空的，请按 README 的说明添加故事。</p>';
      return;
    }

    links.forEach(function (link) {
      appendLinkCard(grid, link);
    });

    var shown = 0;
    books.forEach(function (path) {
      var book = booksByPath[path];
      if (!book) return;
      shown++;

      var card = document.createElement("a");
      card.href = routeHash(cat.id, book.id);
      card.className = "book-card";
      card.title = "打开《" + book.title + "》";

      var coverWrap = document.createElement("div");
      coverWrap.className = "card-cover";

      if (book.cover) {
        var img = document.createElement("img");
        img.alt = book.title;
        img.decoding = "async";
        img.draggable = false;
        img.className = "is-loading";
        img.onload = function () { img.classList.remove("is-loading"); };
        img.onerror = function () {
          img.removeAttribute("src");
          coverWrap.classList.add("no-cover");
        };
        img.src = book.basePath + book.cover;
        coverWrap.appendChild(img);
      } else {
        coverWrap.classList.add("no-cover");
      }
      card.appendChild(coverWrap);

      var title = document.createElement("div");
      title.className = "card-title";
      title.textContent = book.title;
      card.appendChild(title);

      var meta = document.createElement("div");
      meta.className = "card-meta";
      meta.textContent = book.pages.length + " 页" +
        (book.lang === "en" ? " · 英文" : "") +
        (book.grade ? " · 适合" + book.grade + "年级" : "");
      card.appendChild(meta);

      grid.appendChild(card);
    });

    if (shown === 0 && links.length === 0) {
      grid.innerHTML = '<p class="shelf-empty">这一架的故事还在路上，请稍后再看。</p>';
    }
  }

  function showCategory(id) {
    var cat = getCategory(id) || categories[0];
    if (!cat) return;
    currentCategoryId = cat.id;
    try { localStorage.setItem(CATEGORY_KEY, cat.id); } catch (e) {}

    updateChipState();
    updateHint(cat);
    setDocumentTitle(cat, null);

    var grid = document.getElementById("shelf-grid");
    clearCoverLoads(grid);
    renderSkeleton(grid, Math.min(((cat.books || []).length + (cat.links || []).length) || 1, 4));

    var requested = cat.id;
    loadCategoryScripts(cat, function () {
      if (currentCategoryId !== requested) return;
      renderShelf(cat);
    });
  }

  function applyRoute() {
    if (!categories.length) return;
    var route = parseRoute();
    var entry = route.bookId ? findBookEntry(route.bookId) : null;
    var cat = entry ? entry.cat : (getCategory(route.catId) || getCategory(currentCategoryId) || categories[0]);
    if (!cat) return;

    if (entry) {
      currentCategoryId = cat.id;
      try { localStorage.setItem(CATEGORY_KEY, cat.id); } catch (e) {}
      updateChipState();
      updateHint(cat);

      var requested = entry.path;
      loadCategoryScripts(cat, function () {
        var book = booksByPath[requested];
        if (!book) {
          showShelfView();
          renderShelf(cat);
          setDocumentTitle(cat, null);
          return;
        }
        renderShelf(cat);
        openBook(book);
        setDocumentTitle(cat, book);
      });
      return;
    }

    showShelfView();
    if (currentCategoryId === cat.id && document.querySelector("#shelf-grid .book-card")) {
      updateChipState();
      updateHint(cat);
      setDocumentTitle(cat, null);
      return;
    }
    showCategory(cat.id);
  }

  function goHome() {
    var catId = currentCategoryId || (categories[0] && categories[0].id);
    if (!catId) {
      showShelfView();
      return;
    }
    var hash = routeHash(catId);
    if ((location.hash || "") === hash) {
      applyRoute();
    } else {
      location.hash = hash;
    }
  }

  function initShelf() {
    if (!categories.length) {
      document.getElementById("shelf-grid").innerHTML =
        '<p class="shelf-empty">书架还是空的，请按 README 的说明添加故事。</p>';
      return;
    }

    var route = parseRoute();
    if (!route.catId && !route.bookId) {
      var saved = null;
      try { saved = localStorage.getItem(CATEGORY_KEY); } catch (e) {}
      var initial = getCategory(saved) ? saved : categories[0].id;
      history.replaceState(null, "", routeHash(initial));
    }

    renderCategoryBar();
    applyRoute();
  }

  document.addEventListener("DOMContentLoaded", function () {
    domReady = true;
    document.getElementById("back-btn").addEventListener("click", goHome);

    var shareCat = document.getElementById("share-cat-btn");
    if (shareCat) {
      shareCat.addEventListener("click", function () {
        var catId = currentCategoryId || (categories[0] && categories[0].id);
        if (!catId) return;
        copyText(shareUrl(catId), "分类链接已复制");
      });
    }
    var shareBook = document.getElementById("share-book-btn");
    if (shareBook) {
      shareBook.addEventListener("click", function () {
        var book = window.Reader.currentBook && window.Reader.currentBook();
        var catId = currentCategoryId;
        if (!book || !catId) return;
        copyText(shareUrl(catId, book.id), "故事链接已复制");
      });
    }

    var bar = document.getElementById("category-bar");
    bar.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      var chips = Array.prototype.slice.call(bar.querySelectorAll(".category-chip"));
      if (!chips.length) return;
      var idx = chips.findIndex(function (c) { return c.dataset.id === currentCategoryId; });
      if (idx < 0) idx = 0;
      idx += e.key === "ArrowRight" ? 1 : -1;
      if (idx < 0) idx = chips.length - 1;
      if (idx >= chips.length) idx = 0;
      chips[idx].focus();
      location.hash = routeHash(chips[idx].dataset.id);
      e.preventDefault();
    });

    window.addEventListener("hashchange", applyRoute);

    if (catalogReady) initShelf();
  });
})();
