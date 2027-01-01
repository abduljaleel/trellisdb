/* Trellis landing page — progressive enhancement only. */
(function () {
  "use strict";

  /* ------------------------------------------------------------ reveal */

  document.documentElement.classList.add("js");
  var revealEls = document.querySelectorAll("[data-reveal]");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 }
    );
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("in"); });
  }

  /* --------------------------------------------------------- spotlight */

  var reduceMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduceMotion) {
    var rafPending = false;
    var lastX = 50;
    var lastY = 12;
    window.addEventListener(
      "pointermove",
      function (event) {
        lastX = (event.clientX / window.innerWidth) * 100;
        lastY = (event.clientY / window.innerHeight) * 100;
        if (rafPending) return;
        rafPending = true;
        window.requestAnimationFrame(function () {
          rafPending = false;
          document.documentElement.style.setProperty("--mx", lastX + "%");
          document.documentElement.style.setProperty("--my", lastY + "%");
        });
      },
      { passive: true }
    );
  }

  /* -------------------------------------------------------------- copy */

  document.querySelectorAll(".copy").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var target = document.getElementById(btn.getAttribute("data-copy"));
      if (!target) return;
      var text = (target.getAttribute("data-full") || target.textContent).replace(/^\s*\$\s?/gm, "");
      var done = function () {
        btn.textContent = "Copied";
        window.setTimeout(function () { btn.textContent = "Copy"; }, 1500);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {});
      }
    });
  });

  /* --------------------------------------------------- terminal typing */

  var termCode = document.getElementById("qs");

  if (termCode && !reduceMotion) {
    var termPre = termCode.parentNode;
    var fullText = termCode.textContent;

    /* tokenise the coloured spans, then rebuild them with empty text */
    var tokens = [];
    Array.prototype.forEach.call(termCode.childNodes, function (node) {
      if (node.nodeType === 3) {
        tokens.push({ cls: "", text: node.textContent });
      } else if (node.nodeType === 1) {
        tokens.push({ cls: node.className, text: node.textContent });
      }
    });

    // the copy button needs the whole transcript even mid-animation
    termCode.setAttribute("data-full", fullText);
    // lock the box height so typing does not shove the page around
    termPre.style.minHeight = termPre.offsetHeight + "px";
    termPre.classList.add("is-typing");

    var caret = document.createElement("span");
    caret.className = "caret";

    var spans = [];
    termCode.textContent = "";
    tokens.forEach(function (token) {
      var span = document.createElement("span");
      if (token.cls) span.className = token.cls;
      var textNode = document.createTextNode("");
      span.appendChild(textNode);
      termCode.appendChild(span);
      spans.push({ span: span, node: textNode, text: token.text });
    });

    var totalChars = tokens.reduce(function (sum, t) { return sum + t.text.length; }, 0);
    var perSecond = Math.max(320, totalChars / 2.4);
    var shown = 0;
    var tokenIndex = 0;
    var charIndex = 0;
    var startedAt = null;

    function reveal(target) {
      while (shown < target && tokenIndex < spans.length) {
        var item = spans[tokenIndex];
        charIndex += 1;
        shown += 1;
        item.node.nodeValue = item.text.slice(0, charIndex);
        if (charIndex >= item.text.length) {
          tokenIndex += 1;
          charIndex = 0;
        }
      }
      // park the caret at the typing head
      if (tokenIndex < spans.length) {
        spans[tokenIndex].span.appendChild(caret);
      } else {
        termCode.appendChild(caret);
      }
    }

    function frame(now) {
      if (startedAt === null) startedAt = now;
      var target = Math.floor(((now - startedAt) / 1000) * perSecond);
      reveal(target);
      if (shown < totalChars) window.requestAnimationFrame(frame);
    }

    var begin = function () {
      window.setTimeout(function () { window.requestAnimationFrame(frame); }, 420);
    };

    if ("IntersectionObserver" in window) {
      var termObserver = new IntersectionObserver(
        function (entries) {
          if (entries[0].isIntersecting) {
            termObserver.disconnect();
            begin();
          }
        },
        { threshold: 0.25 }
      );
      termObserver.observe(termPre);
    } else {
      begin();
    }
  }

  /* -------------------------------------------------------- playground */

  var ROWS = [
    { id: "ada", name: "Ada Lovelace", team: "research", level: 6, active: true, joined: "2023-02-14" },
    { id: "grace", name: "Grace Hopper", team: "platform", level: 7, active: true, joined: "2022-08-01" },
    { id: "alan", name: "Alan Turing", team: "research", level: 7, active: false, joined: "2021-05-30" },
    { id: "katherine", name: "Katherine Johnson", team: "data", level: 5, active: true, joined: "2024-01-09" },
    { id: "linus", name: "Linus Torvalds", team: "platform", level: 6, active: true, joined: "2020-11-11" }
  ];

  function get(row, field) {
    return field.split(".").reduce(function (obj, key) {
      return obj == null ? undefined : obj[key];
    }, row);
  }

  function matches(row, filter) {
    if (filter == null) return true;
    return Object.keys(filter).every(function (key) {
      var value = filter[key];
      if (key === "$and") return value.every(function (f) { return matches(row, f); });
      if (key === "$or") return value.some(function (f) { return matches(row, f); });

      var actual = get(row, key);
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return Object.keys(value).every(function (op) {
          var arg = value[op];
          switch (op) {
            case "$eq": return actual === arg;
            case "$ne": return actual !== arg;
            case "$gt": return actual > arg;
            case "$gte": return actual >= arg;
            case "$lt": return actual < arg;
            case "$lte": return actual <= arg;
            case "$in": return arg.indexOf(actual) !== -1;
            case "$nin": return arg.indexOf(actual) === -1;
            case "$exists": return arg ? actual !== undefined : actual === undefined;
            case "$contains":
              return typeof actual === "string" &&
                actual.toLowerCase().indexOf(String(arg).toLowerCase()) !== -1;
            case "$like":
              return typeof actual === "string" &&
                new RegExp("^" + String(arg).replace(/%/g, ".*").replace(/_/g, ".") + "$", "i")
                  .test(actual);
            default:
              throw new Error("Unknown operator: " + op);
          }
        });
      }
      return actual === value;
    });
  }

  function sortRows(rows, sort) {
    if (!sort) return rows;
    var desc = sort.charAt(0) === "-";
    var field = desc ? sort.slice(1) : sort;
    return rows.slice().sort(function (a, b) {
      var x = get(a, field);
      var y = get(b, field);
      if (x === y) return 0;
      var cmp = x > y ? 1 : -1;
      return desc ? -cmp : cmp;
    });
  }

  var filterEl = document.getElementById("filter");
  var sortEl = document.getElementById("sort");
  var limitEl = document.getElementById("limit");
  var rowsEl = document.getElementById("rows");
  var metaEl = document.getElementById("meta");
  var errEl = document.getElementById("err");
  var runEl = document.getElementById("run");

  if (!filterEl || !rowsEl) return;

  function cell(text, mono) {
    var td = document.createElement("td");
    td.textContent = text;
    if (mono) td.className = "m";
    return td;
  }

  function render(rows, total, limit) {
    rowsEl.textContent = "";

    if (rows.length === 0) {
      var tr = document.createElement("tr");
      var td = document.createElement("td");
      td.colSpan = 5;
      td.className = "empty";
      td.textContent = "no documents matched";
      tr.appendChild(td);
      rowsEl.appendChild(tr);
    } else {
      rows.forEach(function (row, index) {
        var tr = document.createElement("tr");
        tr.className = "row-in";
        tr.style.animationDelay = index * 45 + "ms";
        tr.appendChild(cell(row.id, true));
        tr.appendChild(cell(row.name, false));
        tr.appendChild(cell(row.team, true));

        var levelTd = document.createElement("td");
        levelTd.className = "m";
        levelTd.textContent = String(row.level);
        tr.appendChild(levelTd);

        var activeTd = document.createElement("td");
        var tag = document.createElement("span");
        tag.className = "tag " + (row.active ? "on" : "off");
        tag.textContent = row.active ? "true" : "false";
        activeTd.appendChild(tag);
        tr.appendChild(activeTd);

        rowsEl.appendChild(tr);
      });
    }

    metaEl.textContent = "total " + total + " · showing " + rows.length + " · limit " + limit;
  }

  function run() {
    errEl.hidden = true;
    var filter;
    try {
      filter = JSON.parse(filterEl.value || "{}");
    } catch (error) {
      errEl.hidden = false;
      errEl.textContent = "filter is not valid JSON — " + error.message;
      return;
    }
    try {
      var limit = Number(limitEl.value) || 5;
      var matched = ROWS.filter(function (row) { return matches(row, filter); });
      var sorted = sortRows(matched, sortEl.value);
      render(sorted.slice(0, limit), matched.length, limit);
    } catch (error) {
      errEl.hidden = false;
      errEl.textContent = error.message;
    }
  }

  runEl.addEventListener("click", run);
  filterEl.addEventListener("input", run);
  sortEl.addEventListener("change", run);
  limitEl.addEventListener("change", run);

  document.querySelectorAll("[data-chip]").forEach(function (chip) {
    chip.addEventListener("click", function () {
      var preset = chip.getAttribute("data-chip");
      filterEl.value = preset;
      run();
    });
  });

  run();
})();
