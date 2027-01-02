// ==UserScript==
// @name         一键查看学习通作业/考试
// @namespace    local.chaoxing.simple-list
// @version      1.4.15
// @homepageURL  https://github.com/w-java123/chaoxing-quick-list
// @supportURL   https://github.com/w-java123/chaoxing-quick-list/issues
// @updateURL    https://raw.githubusercontent.com/w-java123/chaoxing-quick-list/main/chaoxing.user.js
// @downloadURL  https://raw.githubusercontent.com/w-java123/chaoxing-quick-list/main/chaoxing.user.js
// @description  按需查看作业和考试，支持按文件夹与科目筛选，可拖动入口，作业可直达答题页，可在本机忽略或恢复单份作业。
// @icon         https://raw.githubusercontent.com/w-java123/chaoxing-quick-list/main/icon.png
// @match        https://i.chaoxing.com/*
// @match        https://i.mooc.chaoxing.com/*
// @match        https://mooc2-ans.chaoxing.com/*
// @match        https://mooc1.chaoxing.com/mycourse/*
// @match        https://mooc1-api.chaoxing.com/work/stu-work*
// @license      AGPL-3.0-or-later
// @copyright    lcandy2 All Rights Reserved
// @copyright    2025, Coren (Modified based on original work)
// @require      https://cdn.jsdelivr.net/npm/vue@3.4.27/dist/vue.global.prod.js
// @require      data:application/javascript,%3Bwindow.Vue%3DVue%3B
// @require      https://cdn.jsdelivr.net/npm/vuetify@3.6.6/dist/vuetify.min.js
// @require      data:application/javascript,%3B
// @resource     vuetifyCSS https://cdn.jsdelivr.net/npm/vuetify@3.6.6/dist/vuetify.min.css
// @grant        GM_getResourceText
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      mooc1-api.chaoxing.com
// @connect      mooc1.chaoxing.com
// @connect      mooc2-ans.chaoxing.com
// @noframes
// @run-at       document-end
// ==/UserScript==

(() => {
  'use strict';
  if (/\/exam-ans\//.test(location.pathname)) return;

  // 修改版：取自 https://github.com/Cooanyh/chaoxing-list 2.6.0，2026-12-16
  // 沿用原版列表组件和解析，改用弹窗加载，仅保留作业、考试，增加本地忽略。
  // AGPL-3.0-or-later https://www.gnu.org/licenses/agpl-3.0.html
  const vue = Vue;
  const work = 'https://mooc1-api.chaoxing.com/work/stu-work';
  const phone = 'https://mooc1-api.chaoxing.com/exam-ans/exam/phone/examcode';
  let warmedHomeworkConnections = false;
  function warmHomeworkConnections() {
    if (warmedHomeworkConnections || navigator.connection?.saveData) return;
    warmedHomeworkConnections = true;
    // The detail page loads render-blocking assets from both origins.
    for (const origin of ['https://mooc1.chaoxing.com', 'https://mooc-res2.chaoxing.com']) {
      const hint = document.createElement('link');
      hint.rel = 'preconnect';
      hint.href = origin;
      document.head.append(hint);
    }
  }
  function request(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url, timeout: 15000, onerror: reject, ontimeout: reject, onabort: reject,
        onload(res) {
          if (res.status !== 200) return reject();
          const doc = new DOMParser().parseFromString(res.responseText, 'text/html');
          if (doc.querySelector('input[type=password]')) return reject();
          resolve(doc);
        }
      });
    });
  }

  function requestJson(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url, timeout: 15000, onerror: reject, ontimeout: reject, onabort: reject,
        onload(res) {
          if (res.status !== 200) return reject();
          try {
            resolve(JSON.parse(res.responseText));
          } catch (error) {
            reject(error);
          }
        }
      });
    });
  }

  function fetchHtmlFallback(url, referer = '') {
    return fetch(url, {
      credentials: 'include',
      headers: referer ? { Referer: referer } : undefined
    }).then(async res => ({
      ok: res.ok,
      finalUrl: res.url || url,
      text: await res.text()
    })).catch(() => ({ ok: false, finalUrl: url, text: '', error: 'fetch失败' }));
  }

  function requestHtml(url, referer = '') {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (!result.ok || !result.text) {
          // GM 请求被拦截/失败时再用页面同源凭据请求兜底
          fetchHtmlFallback(url, referer).then(fallback => {
            resolve(fallback && fallback.text ? fallback : result);
          });
          return;
        }
        resolve(result);
      };
      try {
        GM_xmlhttpRequest({
          method: 'GET', url, timeout: 12000,
          headers: referer ? { Referer: referer } : undefined,
          onload(res) {
            finish({
              ok: res.status >= 200 && res.status < 300,
              finalUrl: res.finalUrl || url,
              text: res.responseText || '',
              status: res.status
            });
          },
          onerror: () => finish({ ok: false, finalUrl: url, text: '', error: 'GM请求失败' }),
          ontimeout: () => finish({ ok: false, finalUrl: url, text: '', error: 'GM请求超时' }),
          onabort: () => finish({ ok: false, finalUrl: url, text: '', error: 'GM请求中止' })
        });
      } catch (error) {
        finish({ ok: false, finalUrl: url, text: '', error: 'GM不可用' });
      }
    });
  }

  function normalizeChaoxingUrl(rawUrl, baseUrl = 'https://mooc1.chaoxing.com') {
    if (!rawUrl) return '';
    try {
      return new URL(String(rawUrl).replace(/&amp;/g, '&'), baseUrl).href;
    } catch (error) {
      return String(rawUrl);
    }
  }

  function extractHiddenValueFromHtml(html, id) {
    if (!html) return '';
    const safeId = String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const before = new RegExp('id=["\']' + safeId + '["\'][^>]*value=["\']([^"\']+)["\']', 'i');
    const after = new RegExp('value=["\']([^"\']+)["\'][^>]*id=["\']' + safeId + '["\']', 'i');
    const match = html.match(before) || html.match(after);
    return match?.[1] || '';
  }

  function extractWorkEncFromHtml(html) {
    if (!html) return '';
    return extractHiddenValueFromHtml(html, 'workEnc')
      || html.match(/workEnc["']?\s*[:=]\s*["']([a-zA-Z0-9]+)["']/i)?.[1]
      || html.match(/[?&]enc=([a-zA-Z0-9]{16,})/i)?.[1]
      || '';
  }

  function extractStudentEncFromHtml(html) {
    return extractHiddenValueFromHtml(html, 'enc');
  }

  function extractCourseData(data) {
    if (!data || !Array.isArray(data.channelList)) throw Error('未识别课程列表');
    const names = new Map();
    const folderNames = new Map();
    for (const channel of data.channelList) {
      const content = channel?.content;
      const name = typeof content?.folderName === 'string' ? content.folderName.trim() : '';
      if (!name) continue;
      const id = String(channel.key ?? channel.catalogId ?? content.cfid ?? '').trim();
      if (id && !folderNames.has(id)) folderNames.set(id, name);
    }
    const folders = [];
    const seenFolders = new Set();
    for (const name of folderNames.values()) {
      if (seenFolders.has(name)) continue;
      seenFolders.add(name);
      folders.push(name);
    }
    const courseFolders = new Map();
    const classFolders = new Map();
    const cpiByClass = new Map();
    for (const channel of data.channelList) {
      const content = channel?.content;
      const courses = content?.course?.data;
      if (!Array.isArray(courses)) continue;
      const folderName = folderNames.get(String(channel.cfid ?? '').trim()) || '';
      const clazzId = String(content?.id ?? channel.key ?? '').trim();
      const cpi = String(content?.cpi ?? channel?.cpi ?? '').trim();
      for (const course of courses) {
        const id = String(course?.id || '').trim();
        const name = String(course?.name || '').trim();
        if (!id) continue;
        if (name && !names.has(id)) names.set(id, name);
        if (cpi) {
          if (clazzId) cpiByClass.set(id + ':' + clazzId, cpi);
          if (!cpiByClass.has(id)) cpiByClass.set(id, cpi);
        }
        if (!folderName) continue;
        if (!courseFolders.has(id)) courseFolders.set(id, folderName);
        if (clazzId) classFolders.set(id + ':' + clazzId, folderName);
      }
    }
    return { names, folders, courseFolders, classFolders, cpiByClass };
  }

  function extractTasks(doc = document) {
    let taskElements = doc.querySelectorAll("#chaoxing-assignment-wrapper ul.nav > li");
    if (taskElements.length === 0) taskElements = doc.querySelectorAll("ul.nav > li");

    const tasks = Array.from(taskElements).map((task) => {
      var _a, _b, _c;
      const optionElement = task.querySelector('div[role="option"]');
      let title = "";
      let status = "";
      let uncommitted = false;
      let statusKnown = false;
      let course = "";
      let leftTime = "";
      if (optionElement) {
        title = ((_a = optionElement.querySelector("p")) == null ? void 0 : _a.textContent) || "";
        const statusElement = optionElement.querySelector("span:nth-of-type(1)");
        status = (statusElement == null ? void 0 : statusElement.textContent) || "";
        statusKnown = !!statusElement;
        uncommitted = (statusElement == null ? void 0 : statusElement.className.includes("status")) || false;
        course = ((_b = optionElement.querySelector("span:nth-of-type(2)")) == null ? void 0 : _b.textContent) || "";
        leftTime = ((_c = optionElement.querySelector(".fr")) == null ? void 0 : _c.textContent) || "";
      }
      const raw = task.getAttribute("data") || "";
      let workId = "";
      let courseId = "";
      let clazzId = "";
      if (raw) {
        const rawUrl = new URL(raw, work);
        const searchParams = rawUrl.searchParams;
        workId = searchParams.get("workId") || searchParams.get("taskrefId") || "";
        courseId = searchParams.get("courseId") || "";
        clazzId = searchParams.get("clazzId") || searchParams.get("classId") || "";
      }
      return { type: "作业", title, status, statusKnown, uncommitted, course, leftTime, workId, courseId, clazzId, raw };
    });
    return tasks;
  }

  function extractExams(doc = document) {
    let examElements = doc.querySelectorAll("#chaoxing-assignment-wrapper ul.ks_list > li");
    if (examElements.length === 0) examElements = doc.querySelectorAll("ul.ks_list > li");

    const exams = Array.from(examElements).map((exam) => {
      var _a, _b, _c, _d;
      const dlElement = exam.querySelector("dl");
      const imgElement = exam.querySelector("div.ks_pic > img");
      let title = "";
      let timeLeft = "";
      let status = "";
      let expired = false;
      let examId = "";
      let courseId = "";
      let classId = "";
      if (dlElement) {
        title = ((_a = dlElement.querySelector("dt")) == null ? void 0 : _a.textContent) || "";
        timeLeft = ((_b = dlElement.querySelector("dd")) == null ? void 0 : _b.textContent) || "";
      }
      if (imgElement) {
        expired = ((_c = imgElement.getAttribute("src")) == null ? void 0 : _c.includes("ks_02")) || false;
      }
      status = ((_d = exam.querySelector("span.ks_state")) == null ? void 0 : _d.textContent) || "";
      const raw = exam.getAttribute("data") || "";
      if (raw) {
        let fullRaw = raw;
        if (raw.startsWith('/')) fullRaw = new URL(raw, phone).href;
        try {
          const rawUrl = new URL(fullRaw);
          const searchParams = rawUrl.searchParams;
          examId = searchParams.get("taskrefId") || searchParams.get("examId") || "";
          courseId = searchParams.get("courseId") || "";
          classId = searchParams.get("classId") || searchParams.get("clazzId") || searchParams.get("classId") || "";
        } catch (e) { }
      }
      const finished = status.includes("已完成") || status.includes("待批阅");
      return { type: "考试", title, status, timeLeft, expired, finished, examId, courseId, classId, raw };
    });
    return exams;
  }

  function extractExamsFromTable(doc = document) {
    let examRows = doc.querySelectorAll("table.dataTable tr.dataTr");
    if (examRows.length === 0) return [];

    const exams = Array.from(examRows).map((row) => {
      const cells = row.querySelectorAll("td");
      if (cells.length < 9) return null;

      const index = cells[0]?.textContent?.trim() || "";
      const title = cells[1]?.textContent?.trim() || "";
      const timeRange = cells[2]?.textContent?.trim() || "";
      const duration = cells[3]?.textContent?.trim() || "";
      const examStatus = cells[4]?.textContent?.trim() || "";
      const answerStatus = cells[5]?.textContent?.trim() || "";
      const score = cells[6]?.textContent?.trim() || "---";
      const examMethod = cells[7]?.textContent?.trim() || "";

      // 从操作链接中提取参数
      const actionLink = cells[8]?.querySelector("a");
      const actionText = actionLink?.textContent?.trim() || "";
      const onclickAttr = actionLink?.getAttribute("onclick") || "";

      let courseId = "";
      let classId = "";
      let examId = "";
      let raw = "";

      const goMatch = onclickAttr.match(/go\(['"]([^'"]+)['"]\)/);
      if (goMatch) {
        raw = goMatch[1];
        try {
          const fullUrl = new URL(raw, window.location.origin);
          const refer = fullUrl.searchParams.get("refer") || "";
          const referDecoded = decodeURIComponent(refer);
          const referUrl = new URL(referDecoded, window.location.origin);
          courseId = referUrl.searchParams.get("courseId") || fullUrl.searchParams.get("moocId") || "";
          classId = referUrl.searchParams.get("classId") || fullUrl.searchParams.get("clazzid") || "";
          examId = referUrl.searchParams.get("examId") || "";
        } catch (e) {
          const moocMatch = onclickAttr.match(/moocId=(\d+)/);
          const clazzMatch = onclickAttr.match(/clazzid=(\d+)/);
          const examIdMatch = onclickAttr.match(/examId=(\d+)/);
          if (moocMatch) courseId = moocMatch[1];
          if (clazzMatch) classId = clazzMatch[1];
          if (examIdMatch) examId = examIdMatch[1];
        }
      }

      const expired = examStatus.includes("已结束");
      const finished = answerStatus.includes("已完成") || answerStatus.includes("待批阅");
      const status = answerStatus || examStatus;
      const timeLeft = expired ? "已结束" : timeRange;

      return {
        type: "考试",
        title,
        status,
        timeLeft,
        timeRange,
        duration,
        examStatus,
        answerStatus,
        score,
        examMethod,
        expired,
        finished,
        examId,
        courseId,
        classId,
        raw
      };
    }).filter(e => e !== null);

    return exams;
  }

  const API_VISIT_COURSE = "https://mooc1.chaoxing.com/visit/stucoursemiddle?ismooc2=1";
  const API_EXAM_LIST = "https://mooc1.chaoxing.com/exam-ans/exam/test/examcode/examlist?edition=1&nohead=0&fid=";
  const API_OPEN_EXAM = "https://mooc1-api.chaoxing.com/exam-ans/exam/test/examcode/examnotes";
  const API_COURSES = "https://mooc1-api.chaoxing.com/mycourse/backclazzdata?view=json&mcode=";
  const UNKNOWN_COURSE = "未识别科目";
  const UNGROUPED = "__ungrouped__";
  const UNGROUPED_LABEL = "未分组";
  const homeworkEncCache = new Map();
  const homeworkListCache = new Map();
  const homeworkListRequests = new Map();
  const homeworkListCacheMs = 60000;
  const homeworkDetailCache = vue.shallowReactive(new Map());
  const homeworkDetailRequests = new Map();
  const homeworkDetailCacheMs = 120000;
  const viewedDetailCacheMs = 60 * 60 * 1000;
  const detailKey = item => JSON.stringify([item.key || [item.courseId, item.clazzId, item.workId, item.title], item.status, item.uncommitted]);

  function cacheDetail(item, entry) {
    const key = detailKey(item);
    homeworkDetailCache.set(key, entry);
    setTimeout(() => {
      if (homeworkDetailCache.get(key) === entry) homeworkDetailCache.delete(key);
    }, entry.expiresAt - Date.now());
  }

  function recentDetails(uid) {
    const saved = GM_getValue('viewedDetails:' + uid, []);
    return Array.isArray(saved) ? saved.filter(entry => entry?.expiresAt > Date.now()) : [];
  }

  function rememberViewed(item, url) {
    if (!item.detailUid || !item.key || !item.courseId || !item.clazzId || item.uncommitted) return;
    const key = detailKey(item);
    const previous = homeworkDetailCache.get(key);
    if (previous?.key === key) return;
    const entry = { key, url, expiresAt: Date.now() + viewedDetailCacheMs };
    cacheDetail(item, entry);
    try {
      const others = recentDetails(item.detailUid).filter(row => row.key !== key);
      GM_setValue('viewedDetails:' + item.detailUid, [entry, ...others.slice(0, 199)]);
    } catch (error) {
      console.warn('作业详情链接仅在本页缓存');
    }
  }
  const directDebugLogs = [];

  function directLog(stage, detail) {
    let text = '';
    try {
      text = typeof detail === 'string' ? detail : JSON.stringify(detail);
    } catch (error) {
      text = String(detail);
    }
    const line = `[作业直达] ${stage}: ${text}`;
    directDebugLogs.push(line);
    if (directDebugLogs.length > 80) directDebugLogs.shift();
    try { window.__chaoxingHomeworkDebug = directDebugLogs; } catch (error) { }
    console.info(line);
  }

  let courseNames = new Map();
  let courseFolders = new Map();
  let classFolders = new Map();
  let cpiByClass = new Map();
  let folders = [];

  function matchingHomeworkUrl(rawUrl, baseUrl, item, detailOnly = false) {
    if (!rawUrl) return '';
    let url;
    try { url = new URL(rawUrl, baseUrl); } catch (error) { return ''; }
    if (url.protocol !== 'https:' || !['mooc1.chaoxing.com', 'mooc1-api.chaoxing.com', 'mooc2-ans.chaoxing.com'].includes(url.hostname)) return '';
    const route = url.pathname.match(/^\/(?:(?:mooc-ans|mooc2-ans)\/)?mooc2\/work\/(dowork|view|task)\/?$/i)?.[1]?.toLowerCase();
    const nativeNotice = url.pathname === '/mooc-ans/android/mtaskmsgspecial';
    if (detailOnly ? !route || route === 'task' : !route && !nativeNotice) return '';

    const params = url.searchParams;
    const workId = params.get('workId') || params.get('workid') || params.get('work_id')
      || (nativeNotice ? params.get('taskrefId') : params.get('workRelationId'));
    const courseId = params.get('courseId') || params.get('courseid');
    const classId = params.get('classId') || params.get('clazzId') || params.get('clazzid');
    if (!item.workId || workId !== String(item.workId)
      || (item.courseId && (detailOnly || courseId) && courseId !== String(item.courseId))
      || (item.clazzId && (detailOnly || classId) && classId !== String(item.clazzId))) return '';
    return url.href;
  }

  const normalizeHomeworkTitle = title => String(title || '').normalize('NFKC').replace(/\s+/g, '');

  function confirmedHomeworkDetail(response, baseUrl, item, answerId = '') {
    const url = response.ok && matchingHomeworkUrl(response.finalUrl, baseUrl, item, true);
    if (!url || (answerId && answerId !== '0' && new URL(url).searchParams.get('answerId') !== answerId)) return '';
    const doc = new DOMParser().parseFromString(response.text, 'text/html');
    const title = normalizeHomeworkTitle(doc.querySelector('h2.mark_title')?.textContent);
    const pageWorkId = doc.querySelector('input#workId')?.value;
    if (!title && !pageWorkId) return '';
    if ((title && title !== normalizeHomeworkTitle(item.title)) || (pageWorkId && pageWorkId !== String(item.workId))) {
      directLog('详情页与所选作业不符', { expectedWorkId: item.workId, pageWorkId, expectedTitle: item.title });
      return '';
    }
    return url;
  }

  async function followHomeworkEntry(entryUrl, item) {
    if (!matchingHomeworkUrl(entryUrl, work, item)) return '';
    const answerId = new URL(entryUrl).searchParams.get('answerId');
    const response = await requestHtml(entryUrl);
    const finalUrl = response.finalUrl || entryUrl;
    const landing = new URL(finalUrl);
    directLog('作业入口响应', { ok: response.ok, path: landing.pathname, expectedWorkId: item.workId, landingWorkId: landing.searchParams.get('workId'), status: response.status });
    if (!response.ok) return '';
    const redirectUrl = confirmedHomeworkDetail(response, entryUrl, item, answerId);
    if (redirectUrl) return redirectUrl;

    // Some work entry pages contain the destination in an HTML link or a script redirect.
    const html = response.text.replace(/&amp;/g, '&').replace(/\\\//g, '/');
    const links = html.matchAll(/["'\s=]((?:https?:)?(?:\/\/[^/"'\s<>]+)?\/(?:(?:mooc-ans|mooc2-ans)\/)?mooc2\/work\/(?:dowork|view)\?[^"'\s<>\\]+)/gi);
    for (const [, rawUrl] of links) {
      const url = matchingHomeworkUrl(rawUrl, finalUrl, item, true);
      if (!url || url === finalUrl) continue;
      if (answerId && answerId !== '0' && new URL(url).searchParams.get('answerId') !== answerId) continue;
      const detailUrl = confirmedHomeworkDetail(await requestHtml(url, finalUrl), url, item, answerId);
      if (detailUrl) return detailUrl;
    }
    return '';
  }

  function pickDirectUrlFromWorkList(doc, item, baseUrl) {
    const targetTitle = normalizeHomeworkTitle(item.title);
    const items = doc.querySelectorAll('li, .bottomList ul li, .work-list li');
    for (const li of items) {
      let candidateUrl = li.getAttribute('data')
        || li.querySelector('[data]')?.getAttribute('data')
        || li.querySelector('a[href*="work"], a[href*="doHomeWork"]')?.getAttribute('href')
        || '';
      if (!candidateUrl && li.innerHTML) {
        const urlInHtml = li.innerHTML.match(/(?:https?:)?\/\/[^"'\s<>)]*work[^"'\s<>)]*/i);
        if (urlInHtml?.[0]) candidateUrl = urlInHtml[0];
      }
      const url = matchingHomeworkUrl(candidateUrl, baseUrl, item);
      if (!url) continue;
      const title = normalizeHomeworkTitle(li.querySelector('.overHidden2, .tit')?.textContent);
      if (!title || title === targetTitle) return url;
    }
    return '';
  }

  function readCourseAccessFromHtml(html, finalUrl) {
    let urlEnc = '';
    let urlOpenc = '';
    let urlT = '';
    try {
      const parsed = new URL(finalUrl);
      urlEnc = parsed.searchParams.get('enc') || '';
      urlOpenc = parsed.searchParams.get('openc') || '';
      urlT = parsed.searchParams.get('t') || '';
    } catch (error) { }
    const frameMatch = String(html || '').match(/<iframe[^>]+src=["']([^"']*\/work\/[^"']+)["']/i);
    const htmlEnc = extractStudentEncFromHtml(html);
    return {
      stuenc: htmlEnc || urlEnc,
      workEnc: extractWorkEncFromHtml(html),
      openc: extractHiddenValueFromHtml(html, 'openc') || urlOpenc,
      t: extractHiddenValueFromHtml(html, 't') || urlT,
      directFrameSrc: frameMatch?.[1] ? normalizeChaoxingUrl(frameMatch[1], 'https://mooc1.chaoxing.com') : '',
      finalStuUrl: finalUrl || ''
    };
  }

  async function fetchCourseAccess(courseId, classId, cpi, middleUrl, stuFallbackUrl) {
    const middleRes = await requestHtml(middleUrl, 'https://mooc2-ans.chaoxing.com/');
    directLog('课程中间页', { ok: middleRes.ok, finalUrl: middleRes.finalUrl, length: middleRes.text?.length || 0 });
    let finalStuUrl = middleRes.ok && middleRes.finalUrl ? middleRes.finalUrl : stuFallbackUrl;
    let courseHtml = middleRes.text || '';
    let followedLegacy = false;
    if (/\/mooc2-ans-vue\/fanyav3\/stu/i.test(finalStuUrl)) {
      try {
        const legacyUrl = new URL(finalStuUrl);
        legacyUrl.pathname = '/mooc2-ans/mycourse/stu';
        legacyUrl.searchParams.set('courseid', courseId);
        legacyUrl.searchParams.set('clazzid', classId);
        legacyUrl.searchParams.set('v', '2');
        legacyUrl.searchParams.set('pageHeader', '-1');
        legacyUrl.searchParams.set('hideHead', '0');
        legacyUrl.searchParams.set('forceMooc2', 'true');
        const legacyRes = await requestHtml(legacyUrl.href, finalStuUrl);
        const legacyAccess = readCourseAccessFromHtml(legacyRes.text, legacyRes.finalUrl || legacyUrl.href);
        directLog('新版课程页回退旧版', {
          ok: legacyRes.ok,
          finalUrl: legacyRes.finalUrl,
          hasWorkEnc: !!legacyAccess.workEnc,
          hasStuEnc: !!legacyAccess.stuenc,
          hasFrame: !!legacyAccess.directFrameSrc
        });
        if (legacyRes.ok && legacyRes.text) {
          finalStuUrl = legacyRes.finalUrl || legacyUrl.href;
          courseHtml = legacyRes.text;
          followedLegacy = true;
        }
      } catch (error) { }
    }
    let access = readCourseAccessFromHtml(courseHtml, finalStuUrl);
    if (!access.workEnc && !access.directFrameSrc && !followedLegacy) {
      const needLegacy = /\/fanyav3\/stu/i.test(finalStuUrl) || !/^https?:/i.test(finalStuUrl);
      const retryUrl = needLegacy ? stuFallbackUrl : finalStuUrl;
      const stuRes = await requestHtml(retryUrl, middleUrl);
      const retryAccess = readCourseAccessFromHtml(stuRes.text, stuRes.finalUrl || retryUrl);
      directLog('课程页兜底', { ok: stuRes.ok, finalUrl: stuRes.finalUrl, hasWorkEnc: !!retryAccess.workEnc, hasStuEnc: !!retryAccess.stuenc });
      if (stuRes.ok && stuRes.text) {
        access = {
          stuenc: retryAccess.stuenc || access.stuenc,
          workEnc: retryAccess.workEnc || access.workEnc,
          openc: retryAccess.openc || access.openc,
          t: retryAccess.t || access.t,
          directFrameSrc: retryAccess.directFrameSrc || access.directFrameSrc,
          finalStuUrl: retryAccess.finalStuUrl || finalStuUrl
        };
      }
    }
    access.fetchedAt = Date.now();
    directLog('课程页令牌', {
      hasStuEnc: !!access.stuenc,
      hasWorkEnc: !!access.workEnc,
      hasOpenc: !!access.openc,
      hasFrame: !!access.directFrameSrc,
      finalStuUrl: access.finalStuUrl
    });
    return access;
  }

  function buildWorkListUrl(courseId, classId, cpi, access, host, useExtra) {
    const params = new URLSearchParams();
    params.set('courseId', courseId);
    params.set('classId', classId);
    if (cpi) params.set('cpi', cpi);
    params.set('ut', 's');
    params.set('t', String(Date.now()));
    if (access.stuenc) params.set('stuenc', access.stuenc);
    if (access.workEnc) params.set('enc', access.workEnc);
    if (useExtra) {
      if (access.openc) params.set('openc', access.openc);
      params.set('isdisplaytable', '2');
    }
    return `https://${host}/mooc2/work/list?${params.toString()}`;
  }

  function workListErrorText(html) {
    if (!html) return '';
    const match = html.match(/参数验证不通过|参数传递不正确|无权限|长时间没有操作|请重新登录|访问受限|未登录/);
    return match ? `返回“${match[0]}”` : '';
  }

  const homeworkClassKey = item => `${item.courseId || ''}_${item.clazzId || item.classId || ''}`;

  function freshHomeworkList(item) {
    const list = homeworkListCache.get(homeworkClassKey(item));
    return list && Date.now() - list.fetchedAt < homeworkListCacheMs ? list : undefined;
  }

  async function fetchHomeworkList(item) {
    const courseId = String(item?.courseId || '').trim();
    const classId = String(item?.clazzId || item?.classId || '').trim();
    if (!courseId || !classId) {
      return { reason: '缺少课程或班级参数' };
    }
    const cacheKey = homeworkClassKey(item);
    try {
      const cpi = String(item?.cpi || cpiByClass.get(courseId + ':' + classId) || cpiByClass.get(courseId) || '').trim();
      let cached = homeworkEncCache.get(cacheKey) || {};
      let { stuenc = '', workEnc = '', directFrameSrc = '', finalStuUrl = '' } = cached;
      const middleUrl = `https://mooc1.chaoxing.com/visit/stucoursemiddle?ismooc2=1&courseid=${encodeURIComponent(courseId)}&clazzid=${encodeURIComponent(classId)}&pageHeader=8`;
      const stuFallbackUrl = `https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/stu?courseid=${encodeURIComponent(courseId)}&clazzid=${encodeURIComponent(classId)}${cpi ? `&cpi=${encodeURIComponent(cpi)}` : ''}&ut=s`;
      let middleRes = null;
      let middleHtml = '';

      if (!workEnc && !directFrameSrc) {
        middleRes = await requestHtml(middleUrl);
        directLog('课程中间页', { ok: middleRes.ok, status: middleRes.status, error: middleRes.error || '', finalUrl: middleRes.finalUrl, length: middleRes.text?.length || 0 });
        finalStuUrl = middleRes.finalUrl || stuFallbackUrl;
        middleHtml = middleRes.text || '';
        const frameMatch = middleHtml.match(/<iframe[^>]+src=["']([^"']*\/work\/[^"']+)["']/i);
        if (frameMatch?.[1]) {
          directFrameSrc = normalizeChaoxingUrl(frameMatch[1], 'https://mooc1.chaoxing.com');
        }
        try {
          stuenc = new URL(finalStuUrl).searchParams.get('enc') || '';
        } catch (error) { }
        workEnc = extractWorkEncFromHtml(middleHtml);

        if (!workEnc && !directFrameSrc) {
          const candidates = [];
          if (finalStuUrl && finalStuUrl !== middleUrl) candidates.push(finalStuUrl);
          candidates.push(stuFallbackUrl);
          candidates.push(`https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/stu?courseid=${encodeURIComponent(courseId)}&clazzid=${encodeURIComponent(classId)}${cpi ? `&cpi=${encodeURIComponent(cpi)}` : ''}&ut=s&pageHeader=8&v=0&hideHead=0`);
          for (const candidateUrl of [...new Set(candidates)]) {
            const stuRes = await requestHtml(candidateUrl.startsWith('http') ? candidateUrl : stuFallbackUrl, middleUrl);
            const stuHtml = stuRes.text || '';
            if (!stuenc && stuRes.finalUrl) {
              try { stuenc = new URL(stuRes.finalUrl).searchParams.get('enc') || ''; } catch (error) { }
            }
            if (!stuenc) stuenc = extractStudentEncFromHtml(stuHtml);
            workEnc = extractWorkEncFromHtml(stuHtml);
            directLog('课程页兜底', { url: candidateUrl, ok: stuRes.ok, status: stuRes.status, finalUrl: stuRes.finalUrl, length: stuHtml.length, hasWorkEnc: !!workEnc, hasStuEnc: !!stuenc, error: stuRes.error || '' });
            if (workEnc) break;
          }
        }
        if (workEnc || directFrameSrc) {
          homeworkEncCache.set(cacheKey, { stuenc, workEnc, directFrameSrc, finalStuUrl });
        }
      }

      if (!directFrameSrc && !workEnc) {
        directLog('缺少课程令牌', { finalStuUrl, middleUrl, middleOk: middleRes?.ok, middleStatus: middleRes?.status, middleLength: middleHtml?.length || 0, middleError: middleRes?.error || '' });
        return { reason: '课程页未返回作业列表入口' };
      }
      const workListUrl = directFrameSrc
        || `https://mooc1.chaoxing.com/mooc2/work/list?courseId=${encodeURIComponent(courseId)}&classId=${encodeURIComponent(classId)}${cpi ? `&cpi=${encodeURIComponent(cpi)}` : ''}&ut=s${stuenc ? `&stuenc=${encodeURIComponent(stuenc)}` : ''}&enc=${encodeURIComponent(workEnc)}`;
      let workRes = await requestHtml(workListUrl, finalStuUrl || middleUrl);
      if (!workRes.ok || !workRes.text) {
        const altUrl = `https://mooc2-ans.chaoxing.com/mooc2/work/list?courseId=${encodeURIComponent(courseId)}&classId=${encodeURIComponent(classId)}${cpi ? `&cpi=${encodeURIComponent(cpi)}` : ''}&ut=s${stuenc ? `&stuenc=${encodeURIComponent(stuenc)}` : ''}&enc=${encodeURIComponent(workEnc)}`;
        workRes = await requestHtml(altUrl, finalStuUrl || middleUrl);
      }
      directLog('作业列表请求', {
        ok: workRes.ok,
        length: workRes.text?.length || 0,
        finalUrl: workRes.finalUrl,
        courseId,
        classId
      });
      if (!workRes.ok || !workRes.text) {
        return { reason: '作业列表请求失败（网络或 HTTP 错误）' };
      }
      const doc = new DOMParser().parseFromString(workRes.text, 'text/html');
      const baseUrl = workRes.finalUrl || workListUrl;
      const list = { doc, baseUrl, fetchedAt: Date.now() };
      if (doc.querySelector('li[data*="/work/"]')) homeworkListCache.set(cacheKey, list);
      return { ...list, response: workRes };
    } catch (error) {
      directLog('解析异常', error?.stack || String(error));
      return { reason: '作业列表解析失败' };
    }
  }

  function loadHomeworkList(item) {
    const key = homeworkClassKey(item);
    if (!homeworkListRequests.has(key)) {
      homeworkListRequests.set(key, fetchHomeworkList(item).finally(() => homeworkListRequests.delete(key)));
    }
    return homeworkListRequests.get(key);
  }

  async function resolveHomeworkFromCourse(item, result, cachedList, prefetch) {
    const lists = cachedList && !prefetch ? [cachedList, null] : [cachedList];
    for (const cached of lists) {
      const list = cached || await loadHomeworkList(item);
      if (!list.doc) {
        result.reason = list.reason;
        return '';
      }
      if (list.response) {
        const redirectedDetail = confirmedHomeworkDetail(list.response, list.baseUrl, item);
        if (redirectedDetail) return redirectedDetail;
      }
      const entry = pickDirectUrlFromWorkList(list.doc, item, list.baseUrl);
      if (!entry) {
        result.reason = '作业列表未匹配到所选作业';
        continue;
      }
      const answerId = new URL(entry).searchParams.get('answerId');
      if (prefetch && (!answerId || answerId === '0')) return '';
      const detail = result.nativeDetail || await followHomeworkEntry(entry, item);
      if (detail) return detail;
      result.reason = '学习通未返回与所选作业相符的详情页';
    }
    return '';
  }

  async function resolveDirectHomeworkUrl(item, result, prefetch = false) {
    const nativeUrl = matchingHomeworkUrl(item.raw, work, item);
    const cachedList = freshHomeworkList(item);
    const courseDetail = resolveHomeworkFromCourse(item, result, cachedList, prefetch);
    if (prefetch || !nativeUrl) return courseDetail;
    if (cachedList) return await courseDetail || followHomeworkEntry(nativeUrl, item);

    const requireDetail = url => {
      if (url) return url;
      throw new Error('未找到详情页');
    };
    try {
      return await Promise.any([
        courseDetail.then(requireDetail),
        followHomeworkEntry(nativeUrl, item).then(url => {
          result.nativeDetail = url;
          return requireDetail(url);
        })
      ]);
    } catch (error) {
      return '';
    }
  }
  const rows = vue.shallowRef([]);
  const filter = vue.ref('pending');
  const folderFilter = vue.ref('');
  const courseFilter = vue.ref('');
  const search = vue.ref('');
  const courseOf = item => String(courseNames.get(String(item.courseId || '')) || item.course || '').trim();
  const folderOf = item => {
    const id = String(item.courseId || '').trim();
    if (!id) return UNGROUPED;
    const clazzId = String(item.clazzId || item.classId || '').trim();
    return (clazzId && classFolders.get(id + ':' + clazzId)) || courseFolders.get(id) || UNGROUPED;
  };
  const folderRows = vue.computed(() => folderFilter.value
    ? rows.value.filter(item => folderOf(item) === folderFilter.value)
    : rows.value);
  function tabMatched(item, tab) {
    if (tab === 'ignored') return item.ignored;
    if (item.ignored) return false;
    return tab === 'pending' ? item.pending : true;
  }
  const tabRows = vue.computed(() => folderRows.value.filter(item => tabMatched(item, filter.value)));
  const scopedRows = vue.computed(() => courseFilter.value
    ? folderRows.value.filter(item => (courseOf(item) || UNKNOWN_COURSE) === courseFilter.value)
    : folderRows.value);
  const active = vue.computed(() => scopedRows.value.filter(item => !item.ignored));
  const pending = vue.computed(() => active.value.filter(item => item.pending));
  const ignored = vue.computed(() => scopedRows.value.filter(item => item.ignored));
  const visible = vue.computed(() => {
    if (filter.value === 'ignored') return ignored.value;
    return filter.value === 'pending' ? pending.value : active.value;
  });

  function minutes(item) {
    const time = item.leftTime || item.timeLeft || '';
    if (!/剩余|倒计时/.test(time)) return Infinity;
    const parts = [...time.matchAll(/(\d+)\s*(天|小时|分钟|分)/g)];
    return parts.length ? parts.reduce((n, [, num, unit]) =>
      n + Number(num) * (unit === '天' ? 1440 : unit === '小时' ? 60 : 1), 0) : Infinity;
  }

  function timeCell({ item }) {
    const raw = item.leftTime || item.timeLeft || '';
    const total = minutes(item);
    let text = raw || '—';
    if (Number.isFinite(total) && /^剩余[\s\d天小时分钟]+$/.test(raw)) {
      const d = Math.floor(total / 1440);
      const h = Math.floor(total / 60) % 24;
      const m = total % 60;
      text = [d && d + '天', h && h + '小时', m && m + '分'].filter(Boolean).join(' ') || raw;
      if (item.type === '考试' && text !== raw) text = '剩余 ' + text;
    }
    return vue.h('span', { class: item.pending && total <= 1440 ? 'time urgent' : 'time', title: raw }, text);
  }

  function emptyText() {
    if (search.value) return '没有匹配的结果，换个关键词试试';
    if (courseFilter.value) return '该科目下暂无记录';
    if (folderFilter.value) return '该文件夹下暂无记录';
    if (filter.value === 'ignored') return '还没有忽略的作业';
    if (filter.value === 'pending') return '暂无未完成项';
    return '暂无记录';
  }

  const statusMarks = [
    [/打回|退回|重做|重交/, '↶', '#a13c09', '#ffead8'],
    [/未提交|未交/, '!', '#b42332', '#ffe9ed'],
    [/未完成|待提交/, '○', '#a75305', '#fff4df'],
    [/待批|批阅中|待评/, '◷', '#7140b7', '#f2eaff'],
    [/已批|已评/, '◎', '#106571', '#ddf6f8'],
    [/已完成|已作答/, '✓', '#087548', '#def7eb'],
    [/已提交|已交/, '↑', '#126c95', '#e2f5ff'],
    [/未开始|待开始/, '◇', '#4951ae', '#ebedff'],
    [/进行中|答题中/, '▶', '#175bc4', '#e6f0ff'],
    [/已过期|已截止|逾期/, '×', '#a32a60', '#ffe7f2'],
    [/已结束/, '■', '#48556a', '#e9eef5']
  ];

  function statusCell({ item }) {
    const text = item.status?.trim() || '未标明';
    const [, mark, color, background] = statusMarks.find(([pattern]) => pattern.test(text))
      || [null, '?', '#536682', '#eff3f8'];
    return vue.h('span', { class: 'status', style: { color, background } }, [
      vue.h('b', { 'aria-hidden': 'true' }, mark), text
    ]);
  }

  function toggleIgnored(item) {
    GM_setValue(item.key, !item.ignored);
    rows.value = rows.value.map(row => row.key === item.key ? {...row, ignored: !item.ignored} : row);
    updateFilters();
  }

  const _sfc_main$2 = /* @__PURE__ */ vue.defineComponent({
    __name: "tasks-list",
    setup(__props) {
      const extractedData = visible;
      const headers = [
        { key: "title", title: "作业名称" },
        { key: "course", title: "课程" },
        { key: "leftTime", title: "剩余时间", sortRaw: (a,b) => minutes(a) - minutes(b) },
        { key: "status", title: "状态" },
        { key: "action", title: "操作", sortable: false },
        { key: "ignore", title: "", sortable: false }
      ];
      const resolvingKeys = vue.reactive(new Set());
      const getCourseFallbackHref = (item) => {
        const courseId = item.courseId;
        const clazzId = item.clazzId;
        const requestUrl = new URL(API_VISIT_COURSE);
        requestUrl.searchParams.append("courseid", courseId);
        requestUrl.searchParams.append("clazzid", clazzId);
        requestUrl.searchParams.append("pageHeader", "8");
        return requestUrl.href;
      };
      const taskKeyOf = item => item.key || [item.courseId, item.clazzId, item.workId, item.title].join('|');
      const cachedDetail = item => {
        const entry = homeworkDetailCache.get(detailKey(item));
        return entry && entry.expiresAt > Date.now() && matchingHomeworkUrl(entry.url, work, item, true);
      };
      const getCourseLinkHref = item => cachedDetail(item) || getCourseFallbackHref(item);
      const prepareDetail = (item, prefetch = false) => {
        const key = detailKey(item);
        const cached = cachedDetail(item);
        if (cached) return Promise.resolve({ url: cached });
        if (homeworkDetailRequests.has(key)) return homeworkDetailRequests.get(key);
        const result = { reason: '' };
        const promise = resolveDirectHomeworkUrl(item, result, prefetch).then(url => {
          if (url) cacheDetail(item, { url, expiresAt: Date.now() + homeworkDetailCacheMs });
          return { url, reason: result.reason };
        }).catch(() => ({ url: '', reason: '解析作业详情失败' }))
          .finally(() => homeworkDetailRequests.delete(key));
        homeworkDetailRequests.set(key, promise);
        return promise;
      };

      const itemsByLink = new Map();
      const visibleLinks = new Set();
      let preparing = 0;
      const runPrefetch = () => {
        while (dialog.open && preparing < 2 && visibleLinks.size) {
          const link = visibleLinks.values().next().value;
          const item = itemsByLink.get(link);
          visibleLinks.delete(link);
          observer.unobserve(link);
          if (!item || cachedDetail(item)) continue;
          preparing++;
          prepareDetail(item, true).finally(() => {
            preparing--;
            runPrefetch();
          });
        }
      };
      const observer = new IntersectionObserver(entries => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) visibleLinks.add(target);
          else visibleLinks.delete(target);
        }
        runPrefetch();
      }, { root: dialog, scrollMargin: "0px 0px 350px" });
      const prepareWhenVisible = {
        mounted(link, { value: item }) {
          if (item.workId && item.courseId && item.clazzId && !item.uncommitted
            && /待批|已完成|已交|已提交|已批|已评/.test(item.status)) {
            itemsByLink.set(link, item);
            observer.observe(link);
          }
        },
        beforeUnmount(link) {
          observer.unobserve(link);
          visibleLinks.delete(link);
          itemsByLink.delete(link);
        }
      };
      vue.onBeforeUnmount(() => {
        observer.disconnect();
        visibleLinks.clear();
        itemsByLink.clear();
      });

      const openHomework = async (event, item) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const cached = cachedDetail(item);
        if (cached) {
          rememberViewed(item, cached);
          if (event.currentTarget.href !== cached) {
            event.preventDefault();
            window.open(cached, '_blank', 'noopener,noreferrer');
          }
          return;
        }
        event.preventDefault();
        const fallbackUrl = getCourseFallbackHref(item);
        const taskKey = detailKey(item);
        if (resolvingKeys.has(taskKey)) return;
        const alreadyPreparing = homeworkDetailRequests.has(taskKey);
        const popupWin = window.open('about:blank', '_blank');
        if (!popupWin) {
          $('footer').textContent = '弹出窗口被浏览器拦截，请允许学习通站点的弹出式窗口。';
        }
        resolvingKeys.add(taskKey);
        let timedOut = false;
        let timeout;
        try {
          const result = await Promise.race([
            prepareDetail(item).then(result => (result.url || !alreadyPreparing) ? result : prepareDetail(item)),
            new Promise(resolve => {
              timeout = setTimeout(() => { timedOut = true; resolve({}); }, 15000);
            })
          ]);
          const finalUrl = result.url || fallbackUrl;
          if (finalUrl === fallbackUrl) {
            const footer = $('footer');
            if (footer) footer.textContent = `未能确认详情页（${timedOut ? '请求超时' : result.reason || '未知原因'}），已打开课程作业列表。`;
          }
          if (popupWin && !popupWin.closed) {
            popupWin.location.href = finalUrl;
            if (result.url) rememberViewed(item, result.url);
          } else if (!popupWin) {
            const opened = window.open(finalUrl, '_blank');
            if (opened && result.url) rememberViewed(item, result.url);
            if (!opened) $('footer').textContent = '弹出窗口被浏览器拦截，请允许学习通站点的弹出式窗口。';
          }
        } finally {
          clearTimeout(timeout);
          resolvingKeys.delete(taskKey);
        }
      };
      return (_ctx, _cache) => {
        const _component_v_btn = vue.resolveComponent("v-btn");
        const _component_v_data_table = vue.resolveComponent("v-data-table");
        return vue.h(_component_v_data_table, {
              "no-data-text": emptyText(), items: vue.unref(extractedData), "item-value": taskKeyOf, search: search.value, mobile: false, hover: "", headers, sticky: "", "items-per-page": "-1", "hide-default-footer": ""
            }, {
              "item.ignore": vue.withCtx(({ item }) => item.key
                ? vue.h(_component_v_btn, { variant: "text", onClick: () => toggleIgnored(item) },
                    () => item.ignored ? "恢复" : "忽略")
                : "缺少作业编号"),
              "item.status": statusCell,
              "item.leftTime": timeCell,
              "item.action": vue.withCtx(({ item }) => [
                vue.withDirectives(vue.createVNode(_component_v_btn, {
                  variant: item.uncommitted ? "tonal" : "plain", color: "primary", href: getCourseLinkHref(item), target: "_blank", rel: "noopener noreferrer",
                  loading: resolvingKeys.has(detailKey(item)), onClick: event => openHomework(event, item)
                }, {
                  default: vue.withCtx(() => [vue.createTextVNode(vue.toDisplayString(item.uncommitted ? "立即完成" : "查看详情"), 1)])
                }, 1032, ["variant", "href", "loading"]), [[prepareWhenVisible, item]])
              ])
        });
      };
    }
  });
  const _sfc_main = /* @__PURE__ */ vue.defineComponent({
    __name: "exams-list",
    setup(__props) {
      const extractedData = visible;
      const headers = [
        { key: "title", title: "考试名称" },
        { key: "timeLeft", title: "考试时间", sortRaw: (a,b) => minutes(a) - minutes(b) },
        { key: "status", title: "状态" },
        { key: "action", title: "操作", sortable: false }
      ];
      const getCourseLinkHref = (item) => {
        if (!item.examId || !item.classId || !item.courseId) return API_EXAM_LIST;
        const requestUrl = new URL(API_OPEN_EXAM);
        requestUrl.searchParams.append("courseId", item.courseId);
        requestUrl.searchParams.append("classId", item.classId);
        requestUrl.searchParams.append("examId", item.examId);
        return requestUrl.href;
      };
      return (_ctx, _cache) => {
        const _component_v_btn = vue.resolveComponent("v-btn");
        const _component_v_data_table = vue.resolveComponent("v-data-table");
        return vue.h(_component_v_data_table, {
              "no-data-text": emptyText(), items: vue.unref(extractedData), search: search.value, mobile: false, hover: "", headers, sticky: "", "items-per-page": "-1", "hide-default-footer": ""
            }, {
              "item.status": statusCell,
              "item.timeLeft": timeCell,
              "item.action": vue.withCtx(({ item }) => [
                vue.createVNode(_component_v_btn, {
                  variant: item.finished || item.expired ? "plain" : "tonal", color: "primary", href: getCourseLinkHref(item), target: "_blank", rel: "noopener noreferrer"
                }, {
                  default: vue.withCtx(() => [vue.createTextVNode(vue.toDisplayString(item.finished || item.expired ? "查看详情" : "前往考试"), 1)])
                }, 1032, ["variant", "href"])
              ])
        });
      };
    }
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = host.attachShadow({mode: 'open'});
  const icon = path => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>';
  const book = icon('M6 3h14v18H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM3 18a3 3 0 0 1 3-3h14M8 3v12m4-7h4');
  const paper = icon('M14 3H5v18h14V8l-5-5v5h5M9 14l2 2 4-5');
  const folderIcon = icon('M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z');
  const allIcon = icon('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z');
  const unfiledIcon = icon('M4 5h16v14H4zM4 13h5l1 2h4l1-2h5');
  root.innerHTML = `
    <style>
      :host{all:initial}
      dialog,nav{font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif;color:#172c42}
      svg{width:18px;height:18px;flex:none}
      button{font:inherit;cursor:pointer}
      nav{position:fixed;right:16px;bottom:13%;z-index:2147483646;display:grid;background:white;border:1px solid #dce5f3;border-radius:14px;box-shadow:0 5px 24px #15376624;padding:4px;user-select:none;touch-action:none;cursor:grab}
      nav.dragging{cursor:grabbing;box-shadow:0 8px 28px #15376640}
      nav button{display:flex;gap:7px;align-items:center;border-radius:10px;padding:10px 12px;color:#2355b8;font-weight:600}
      nav button:hover{background:#edf4ff}
      :focus-visible{outline:2px solid #427df5;outline-offset:-2px}
      *,*::before,*::after{box-sizing:border-box}
      dialog{position:fixed;inset:0;margin:auto;width:min(1040px,94vw);max-width:96vw;max-height:88vh;padding:0;border:0;border-radius:18px;overflow:hidden;box-shadow:0 22px 75px #0a284340;background:white;color:#172c42}
      dialog[open]{display:flex;flex-direction:column}
      dialog::backdrop{background:#13243d70}
      header,footer,.tools{display:flex;align-items:center;gap:12px;flex:none}
      header{background:linear-gradient(110deg,#eef5ff,white 78%);padding:20px 24px}
      header>svg{width:40px;height:40px;padding:9px;background:#275ee1;color:white;border-radius:12px;box-shadow:0 3px 7px #1949a51c}
      strong{font-size:21px;letter-spacing:.5px;margin-right:auto}
      header a,footer{font-size:13px;color:#536a83;text-decoration:none}
      header a:hover{color:#115bc0}
      header button{display:grid;place-items:center;color:#536781;width:32px;height:32px;border-radius:50%;background:#f1f5fb}
      #switch{width:auto;padding:0 10px;color:#2258d1;background:#e6efff;border-radius:8px;white-space:nowrap}
      #switch:hover{background:#d6e6ff}
      @media(max-width:400px){header>svg{display:none}header a{font-size:12px}#switch{font-size:13px;padding:0 6px}}
      header button:hover{background:#dfe9fa}
      .body{display:flex;flex:1;min-height:0;overflow:hidden}
      .content{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
      .folders{width:196px;flex:none;display:flex;flex-direction:column;min-height:0;padding:14px 10px;background:#f7f9fd;border-right:1px solid #e3eaf4}
      .folders[hidden]{display:none}
      .folders h2{display:flex;align-items:center;gap:6px;margin:0 0 8px;padding:0 10px;font-size:12px;line-height:20px;font-weight:600;letter-spacing:.5px;color:#70819a}
      .folders h2 svg{width:15px;height:15px}
      .folder-list{display:flex;flex-direction:column;gap:2px;min-height:0;overflow:auto}
      .folder-list button{display:flex;align-items:center;gap:8px;flex:none;width:100%;height:38px;padding:0 10px;border-radius:9px;color:#4b5f78;text-align:left;font-size:14px}
      .folder-list button:hover{background:#eaf2ff}
      .folder-list button[aria-pressed=true]{background:#e2edff;color:#1d55cc;font-weight:600}
      .folder-list button svg{width:16px;height:16px;color:#6983a3}
      .folder-list button[aria-pressed=true] svg{color:currentColor}
      .folder-list .name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .folder-list .count{min-width:22px;padding:0 6px;border-radius:10px;background:#e9eef6;color:#63758d;font:600 12px/20px system-ui;text-align:center}
      .folder-list button[aria-pressed=true] .count{background:white;color:#1d55cc}
      .tools{flex-wrap:wrap;gap:18px;padding:0 24px;border-bottom:1px solid #e3eaf4}
      .tools button{display:flex;align-items:center;gap:6px;height:56px;color:#55657d;border-bottom:3px solid transparent;padding-top:3px}
      .tools button:hover,.tools button[aria-pressed=true]{color:#2258d1}
      .tools button[aria-pressed=true]{border-color:currentColor;font-weight:600}
      .tools span{font:600 12px/20px system-ui;background:#f1f4f8;border-radius:6px;padding:0 6px}
      .tools button[aria-pressed=true] span{background:#e8efff}
      .tools [hidden],.tools[hidden],footer:empty,section:empty{display:none}
      .tools label{display:flex;align-items:center;gap:8px;border:1px solid #dce3ed;background:#f8fafc;color:#70819a;border-radius:9px;height:36px;width:210px;padding:0 12px;margin-left:auto}
      .tools label.search{width:230px;margin-left:0}
      .tools label:focus-within{outline:2px solid #85b5ff;background:white}
      .tools .subject{position:relative}
      .tools .subject:after{content:'⌄';position:absolute;right:12px;top:4px;font-size:15px;color:#70819a;pointer-events:none}
      .tools select{appearance:none;font:inherit;outline:none;border:0;background:transparent;min-width:0;width:100%;color:#172c42;cursor:pointer;padding:0 20px 0 0;text-overflow:ellipsis}
      input[type=search]{font:inherit;outline:none;min-width:0;width:100%;color:#172c42}
      section{padding:24px}
      footer{padding:10px 24px;background:#fff7e6;color:#83480b}
      main{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
      .v-table{min-height:0;font:14px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#172c42}
      .v-table__wrapper{overflow:auto;overscroll-behavior:contain}
      .v-table .v-table__wrapper>table>thead>tr>th{height:42px;background:#f3f6fb;color:#526579;font-size:13px;white-space:nowrap}
      .v-table .v-table__wrapper>table>tbody>tr>td{height:62px;font-size:14px;padding:7px 16px;overflow-wrap:anywhere;border-color:#edf1f6}
      .v-table .v-table__wrapper>table>tbody>tr>td:first-child{white-space:normal;min-width:165px;overflow-wrap:anywhere;font-weight:600;font-size:15px;padding-left:24px}
      .v-table th:has(+th:last-child:not([aria-sort])),.v-table th:last-child{text-align:center}
      .v-table th:first-child{padding-left:24px!important}
      .v-table td:has(.v-btn){width:1%;padding-inline:8px!important}
      .v-table td:last-child{padding-right:18px!important}
      .v-table .v-btn{font-size:14px;letter-spacing:0;height:32px;border-radius:7px;padding:0 12px}
      .v-table button.v-btn{color:#5f7188}
      .v-table a.v-btn--variant-tonal{background:#edf3ff;color:#2055c9!important}
      .v-table a.v-btn--variant-tonal .v-btn__underlay{opacity:0}
      .v-table a.v-btn--variant-tonal:hover{background:#225adb;color:white!important}
      .v-table .v-btn--variant-plain{opacity:1}
      .v-table .v-btn{white-space:nowrap}
      .v-table td:nth-child(2){color:#52657f}
      .time{font-variant-numeric:tabular-nums;color:#354962}
      .urgent{font-weight:600;color:#c23325}
      .status{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-size:13px;border-radius:20px;padding:3px 10px;background:#eff3f8;color:#536682}
      .status b{font:700 15px/1 "Segoe UI Symbol",sans-serif;text-align:center;width:14px}
      .v-data-table th .v-icon{display:none}
      th[aria-sort=ascending]:after{content:' ↑'}
      th[aria-sort=descending]:after{content:' ↓'}
      @media(max-width:900px){
        header,.tools{padding-inline:16px}
        .folders{width:172px}
        .tools{gap:14px}
        .v-table__wrapper>table,.v-table tbody{display:block}
        .v-table thead{display:none}
        .v-table tbody tr{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:7px 10px;padding:15px 16px;border-bottom:1px solid #e6ebf3}
        .v-table .v-table__wrapper>table>tbody>tr>td:nth-child(n){display:block;border:none;padding:0!important;width:auto;height:auto;min-width:0}
        .v-table td:first-child{grid-area:1/1/2/3}
        .v-table td:has(.status){grid-area:1/3;justify-self:end}
        .v-table td:nth-child(2):not(:has(.time)){grid-area:2/1/3/4}
        .v-table td:has(.time){grid-area:3/1}
        .v-table td:has(a){grid-area:3/2}
        .v-table td:has(button){grid-area:3/3;justify-self:end}
        .v-table td[colspan]{grid-column:1/-1}
      }
      @media(max-width:700px){
        .body{flex-direction:column}
        .folders{width:auto;padding:10px 14px;background:#f8fafd;border-right:0;border-bottom:1px solid #e3eaf4}
        .folders h2{display:none}
        .folder-list{flex-direction:row;gap:6px;overflow-x:auto;overflow-y:hidden;padding-bottom:2px;scrollbar-width:none}
        .folder-list::-webkit-scrollbar{display:none}
        .folder-list button{width:auto;height:34px;padding:0 12px;border:1px solid #dce5f0;border-radius:17px;background:white;gap:6px;font-size:13px}
        .folder-list button[aria-pressed=true]{border-color:#b8d2ff}
        .folder-list button svg{display:none}
        .folder-list .count{min-width:0;padding:0 2px;background:transparent}
        .folder-list button[aria-pressed=true] .count{background:transparent}
      }
      @media(max-width:630px){
        .tools{gap:0;justify-content:space-between;padding-bottom:12px}
        .tools label,.tools label.search{width:100%;margin-left:auto}
        .tools label.search{margin-left:0}
        .tools label+label{margin-top:8px}
        .tools button{height:44px;margin-bottom:10px;font-size:13px}
        header{gap:8px;padding:14px}
        strong{font-size:18px}
        header>svg{width:34px;height:34px;padding:7px}
        .v-table .v-btn{padding:0 8px;min-width:0}
      }
    </style>
    <nav title="按住可拖动"><button>${book}查看作业</button><button>${paper}查看考试</button></nav>
    <dialog aria-labelledby="title"><header><strong id="title"></strong><button id="switch"></button><a target="_blank" rel="noopener noreferrer">学习通原页 ↗</a><button id="close" aria-label="关闭">${icon('M6 6l12 12M18 6 6 18')}</button></header>
      <div class="body">
        <aside class="folders" hidden><h2>${folderIcon}文件夹</h2><div class="folder-list" role="group" aria-label="按文件夹筛选"></div></aside>
        <div class="content">
          <div class="tools"><button id="pending"></button><button id="all"></button><button id="ignored"></button><label class="subject">${icon('M3 5h18M6 12h12M10 19h4')}<select aria-label="按科目筛选"></select></label><label class="search">${icon('M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6')}<input type="search" aria-label="搜索"></label></div>
          <section></section><main></main>
        </div>
      </div>
      <footer></footer></dialog>`;
  const $ = css => root.querySelector(css);
  const dialog = $('dialog');
  const input = $('input');
  const courseSelect = $('select');
  const ui = Vuetify.createVuetify();
  const style = document.createElement('style');
  style.textContent = GM_getResourceText('vuetifyCSS') + ui.theme.styles.value;
  root.prepend(style);

  function updateFolderList() {
    const aside = $('.folders');
    const list = $('.folder-list');
    if (!folders.length) {
      aside.hidden = true;
      list.replaceChildren();
      folderFilter.value = '';
      return;
    }
    const allowed = ['', ...folders];
    if (rows.value.some(item => folderOf(item) === UNGROUPED)) allowed.push(UNGROUPED);
    if (!allowed.includes(folderFilter.value)) folderFilter.value = '';
    aside.hidden = false;
    const tabScopedRows = rows.value.filter(item => tabMatched(item, filter.value));
    const entries = [
      { value: '', label: '全部', svg: allIcon },
      ...folders.map(name => ({ value: name, label: name, svg: folderIcon })),
      ...(allowed.includes(UNGROUPED) ? [{ value: UNGROUPED, label: UNGROUPED_LABEL, svg: unfiledIcon }] : [])
    ];
    list.replaceChildren(...entries.map(entry => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.folder = entry.value;
      button.setAttribute('aria-pressed', String(folderFilter.value === entry.value));
      button.innerHTML = entry.svg;
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = entry.label;
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = tabScopedRows.filter(item => !entry.value || folderOf(item) === entry.value).length;
      button.append(name, count);
      button.onclick = () => {
        folderFilter.value = entry.value;
        updateFilters();
        resetScroll();
      };
      return button;
    }));
  }
  function updateFilters() {
    updateFolderList();
    const names = [...new Set(tabRows.value.map(courseOf).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'zh-CN'));
    if (tabRows.value.some(item => !courseOf(item))) names.push(UNKNOWN_COURSE);
    if (!names.includes(courseFilter.value)) courseFilter.value = '';
    courseSelect.replaceChildren();
    for (const [value, text] of [['', '全部科目'], ...names.map(name => [name, name])]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      courseSelect.append(option);
    }
    courseSelect.value = courseFilter.value;
    function label(id, text, count) {
      const badge = document.createElement('span');
      badge.textContent = count;
      $(id).replaceChildren(text + ' ', badge);
    }
    label('#pending', '未完成', pending.value.length);
    label('#all', '全部', active.value.length);
    label('#ignored', '已忽略', ignored.value.length);
    for (const button of root.querySelectorAll('.tools button')) {
      button.setAttribute('aria-pressed', button.id === filter.value);
    }
  }
  function resetScroll() {
    $('.v-table__wrapper')?.scrollTo(0, 0);
  }
  input.oninput = () => { search.value = input.value.trim(); resetScroll(); };
  courseSelect.onchange = () => {
    courseFilter.value = courseSelect.value;
    updateFilters();
    resetScroll();
  };
  for (const button of root.querySelectorAll('.tools button')) {
    button.onclick = () => {
      filter.value = button.id;
      search.value = input.value = '';
      updateFilters();
      resetScroll();
    };
  }

  async function load(source) {
    const doc = await request(source);
    const selector = source === work ? 'ul.nav' : source === phone ? 'ul.ks_list' : 'table.dataTable';
    if (!doc.querySelector(selector)) throw Error('未识别列表');
    if (source === work) return extractTasks(doc).filter(item => item.title);
    return source === phone ? extractExams(doc) : extractExamsFromTable(doc);
  }

  async function loadCourseData() {
    return extractCourseData(await requestJson(API_COURSES));
  }

  let sequence = 0;
  let app;
  async function openList(homework) {
    const run = ++sequence;
    app?.unmount();
    app = null;
    $('.tools').hidden = true;
    $('.folders').hidden = true;
    $('#ignored').hidden = !homework;
    $('header>svg')?.remove();
    $('header').insertAdjacentHTML('afterbegin', homework ? book : paper);
    $('#title').textContent = homework ? '作业列表' : '考试列表';
    search.value = input.value = '';
    folderFilter.value = '';
    courseFilter.value = '';
    input.placeholder = homework ? '搜索作业或课程' : '搜索考试';
    $('section').textContent = '正在读取…';
    $('footer').textContent = '';
    $('header a').href = homework ? work : API_EXAM_LIST;
    $('#switch').textContent = homework ? '切换到考试' : '切换到作业';
    $('#switch').onclick = () => openList(!homework);
    if (!dialog.open) dialog.showModal();
    if (homework) warmHomeworkConnections();
    const sources = homework ? [work] : [phone, API_EXAM_LIST];
    const [results, courseResult] = await Promise.all([
      Promise.allSettled(sources.map(load)),
      Promise.allSettled([loadCourseData()]).then(([result]) => result)
    ]);
    if (run !== sequence) return;
    if (results.every(r => r.status === 'rejected')) {
      $('section').textContent = '无法读取列表，请确认已登录学习通，或打开原页核对。';
      return;
    }
    $('section').textContent = '';
    const notes = [];
    if (results.some(r => r.status === 'rejected')) notes.push('部分考试来源读取失败，请核对原页。');
    if (courseResult?.status === 'rejected') notes.push(homework ? '课程列表读取失败，暂用列表课程简称筛选。' : '课程列表读取失败，暂不能按文件夹和科目筛选。');
    $('footer').textContent = notes.join(' ');
    const courseData = courseResult.status === 'fulfilled'
      ? courseResult.value
      : { names: new Map(), folders: [], courseFolders: new Map(), classFolders: new Map(), cpiByClass: new Map() };
    courseNames = courseData.names;
    folders = courseData.folders;
    courseFolders = courseData.courseFolders;
    classFolders = courseData.classFolders;
    cpiByClass = courseData.cpiByClass || new Map();
    if (homework) {
      const uid = document.cookie.match(/(?:^|;\s*)_uid=(\d+)/)?.[1] || 'local';
      const detailUid = uid === 'local' ? '' : uid;
      const viewed = new Map(detailUid ? recentDetails(detailUid).map(entry => [entry.key, entry]) : []);
      rows.value = results[0].value.map(item => {
        const legacyKey = item.workId && 'ignored:' + uid + ':' + JSON.stringify([item.courseId || null, item.clazzId || null, item.workId]);
        const key = item.workId && 'ignored:' + uid + ':' + JSON.stringify([item.courseId || null, item.clazzId || null, item.workId, String(item.title || '').trim()]);
        const stored = key ? GM_getValue(key, legacyKey && legacyKey !== key ? GM_getValue(legacyKey, false) : false) : false;
        const row = {...item, key, detailUid, ignored: !!key && stored};
        const entry = viewed.get(detailKey(row));
        if (entry && matchingHomeworkUrl(entry.url, work, row, true)) cacheDetail(row, entry);
        return row;
      });
    } else {
      const freshExams = [];
      const seenExamKeys = new Set();
      for (const e of results.flatMap(result => result.value || [])) {
        const key = e.examId || e.title;
        if (key && seenExamKeys.has(key)) continue;
        if (key) seenExamKeys.add(key);
        freshExams.push(e);

      }
      rows.value = freshExams;
    }
    rows.value = rows.value.map(item => ({
      ...item,
      pending: homework
        ? !/待批|已交|已提交|已完成|已批|过期|截止|已结束/.test(item.status) && (item.uncommitted || /未交|未提交|未完成|打回|重做/.test(item.status) || !item.status)
        : !item.finished && !item.expired && !/已结束|已提交|已交卷/.test(item.status)
    })).sort((a,b) => Number(b.pending) - Number(a.pending) || minutes(a) - minutes(b));
    filter.value = 'pending';
    updateFilters();
    $('.tools').hidden = false;
    app = vue.createApp(homework ? _sfc_main$2 : _sfc_main);
    app.use(ui).mount($('main'));
  }
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) dialog.close();
  };
  $('#close').onclick = () => dialog.close();
  $('nav button').onclick = () => openList(true);
  $('nav button:last-child').onclick = () => openList(false);

  const nav = $('nav');
  const NAV_POSITION_KEY = 'ui:nav-position';
  function moveNav(left, top) {
    const rect = nav.getBoundingClientRect();
    const width = rect.width || 120;
    const height = rect.height || 88;
    const x = Math.min(Math.max(4, left), Math.max(4, window.innerWidth - width - 4));
    const y = Math.min(Math.max(4, top), Math.max(4, window.innerHeight - height - 4));
    nav.style.left = Math.round(x) + 'px';
    nav.style.top = Math.round(y) + 'px';
    nav.style.right = 'auto';
    nav.style.bottom = 'auto';
  }
  let navDrag = null;
  let suppressNavClick = false;
  nav.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const rect = nav.getBoundingClientRect();
    navDrag = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      left: rect.left, top: rect.top, moved: false
    };
  });
  window.addEventListener('pointermove', event => {
    if (!navDrag || event.pointerId !== navDrag.id) return;
    const dx = event.clientX - navDrag.startX;
    const dy = event.clientY - navDrag.startY;
    if (!navDrag.moved && Math.hypot(dx, dy) < 4) return;
    if (!navDrag.moved) {
      navDrag.moved = true;
      nav.classList.add('dragging');
      try { nav.setPointerCapture(event.pointerId); } catch (error) { }
    }
    event.preventDefault();
    moveNav(navDrag.left + dx, navDrag.top + dy);
  }, { passive: false });
  function endNavDrag(event) {
    if (!navDrag || event.pointerId !== navDrag.id) return;
    const moved = navDrag.moved;
    navDrag = null;
    nav.classList.remove('dragging');
    if (!moved) return;
    const rect = nav.getBoundingClientRect();
    GM_setValue(NAV_POSITION_KEY, { left: Math.round(rect.left), top: Math.round(rect.top) });
    suppressNavClick = true;
    setTimeout(() => { suppressNavClick = false; }, 80);
  }
  window.addEventListener('pointerup', endNavDrag);
  window.addEventListener('pointercancel', endNavDrag);
  nav.addEventListener('click', event => {
    if (!suppressNavClick) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  window.addEventListener('resize', () => {
    if (!nav.style.left) return;
    moveNav(parseFloat(nav.style.left), parseFloat(nav.style.top));
  });
  const savedNav = GM_getValue(NAV_POSITION_KEY, null);
  if (savedNav && Number.isFinite(savedNav.left) && Number.isFinite(savedNav.top)) {
    moveNav(savedNav.left, savedNav.top);
  }
})();

