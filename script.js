if (window.pdfjsLib) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    // =========================================================================
    // 1. CONSTANTES DE STORAGE, MIGRAÇÃO V3 -> V4, OAUTH REAL E SEGURANÇA
    // =========================================================================
    const STORAGE_KEY_USERS_V3 = 'nexus_users_db_v3';
    const STORAGE_KEY_USERS = 'nexus_users_db_v4';
    const STORAGE_KEY_MIGRATION_V3_V4 = 'nexus_v3_to_v4_migration_status';
    const STORAGE_KEY_SESSION = 'nexus_active_session_v4';
    const STORAGE_KEY_PREFS = 'nexus_prefs_v4';
    const STORAGE_KEY_ATTEMPTS = 'nexus_login_attempts_v4';
    const STORAGE_KEY_FEEDBACKS = 'nexus_feedbacks_v4';
    const STORAGE_KEY_LAST_AUTH_METHOD = 'nexus_last_auth_method_v1';
    const STORAGE_KEY_GEMINI_BACKEND = 'nexus_gemini_backend_cfg_v1';
    const STORAGE_KEY_FIN = 'nexus_finance_data_v1';
    const PBKDF2_ITERATIONS = 600000;
    const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
    const FEEDBACK_CONTACT_EMAIL = 'contato@nexus-rotina.app';
    const FEEDBACK_API_ENDPOINT = '/api/feedback';

    const OAUTH_ENDPOINTS = {
      google: '/api/auth/google/login',
      apple: '/api/auth/apple/login',
      session: '/api/auth/session',
      logout: '/api/auth/logout'
    };

  const ALLOWED_AGENT_TOOLS = new Set([
   'create_habit',
   'complete_habit',
   'add_inbox_task',
   'register_expense',
   'create_task',
   'update_task',
   'complete_task',
   'delete_task',
   'update_daily_routine',
   'register_habit'
 ]);


         const DEFAULT_BACKEND_CONFIG = {
      chatEndpoint: '/api/chat',
      inviteCode: '',
      model: 'gemini-3.5-flash-lite',
      detailLevel: 'equilibrado',
      tone: 'natural',
      responseFormat: 'organizado',
      allowRoutineContext: true,
      allowProjectsContext: true,
      allowHistoryContext: true,
      allowDocumentsContext: true
    };
    let agentSettingsDirty = false;

    const WEEKDAY_NAMES = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const ICS_DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

        const DEFAULT_PREFS = {
      palette: 'padrao',
      highContrast: false,
      dyslexiaFont: false,
      readingRuler: false,
      readingMask: false,
      fontScale: 1,
      calmMode: false,
      ttsEnabled: false,
      screenReaderAssist: false,
      vlibrasEnabled: false,
      cookieConsent: null
    };


    let prefs = loadPrefs();
    let backendConfig = loadBackendConfig();
    let activeDateStr = getLocalDateISO();
    let activeConversationId = null;
    let activeProjectId = null;
    let pendingAttachment = null;
    let lastAnalyzedDoc = null;
    let isSidebarCollapsed = false;
    let isHardDayModeActive = false;
    let hardDayDismissedForDate = null;
    let selectedFeedbackRating = 5;
    let reminderMonitorInterval = null;
    let lastNotifiedMinuteKey = '';
    let pendingBackupPayload = null;
    let lastFocusedElementBeforeModal = null;
    let activeChatAbortController = null;
    let activeStreamTimer = null;
    let activeStreamFinalizeFn = null;
    let serverAuthenticatedUser = null;

    // =========================================================================
    // MIGRAÇÃO AUTOMÁTICA E SEGURA DE DADOS DA V3 PARA A V4
    // =========================================================================
        function migrateLocalStorageV3ToV4() {
      try {
        const existingV4Raw = localStorage.getItem(STORAGE_KEY_USERS);
        if (existingV4Raw) {
          const parsedV4 = JSON.parse(existingV4Raw);
          if (parsedV4 && typeof parsedV4 === 'object' && Object.keys(parsedV4).length > 0) {
            localStorage.setItem(STORAGE_KEY_MIGRATION_V3_V4, 'already_present_v4');
            return { status: 'skipped_v4_exists' };
          }
        }

        const sourceKey = localStorage.getItem('nexus_enterprise_users_v3')
          ? 'nexus_enterprise_users_v3'
          : (localStorage.getItem(STORAGE_KEY_USERS_V3) ? STORAGE_KEY_USERS_V3 : null);

        const v3Raw = sourceKey ? localStorage.getItem(sourceKey) : null;
        if (!v3Raw) {
          localStorage.setItem(STORAGE_KEY_MIGRATION_V3_V4, 'no_v3_data');
          return { status: 'no_v3_source' };
        }

        const parsedV3 = JSON.parse(v3Raw);
        if (!parsedV3 || typeof parsedV3 !== 'object' || Array.isArray(parsedV3)) {
          localStorage.setItem(STORAGE_KEY_MIGRATION_V3_V4, 'corrupted_v3');
          return { status: 'corrupted_v3' };
        }

        localStorage.setItem(`${STORAGE_KEY_USERS_V3}_backup_pre_v4_1`, v3Raw);

        const converted = {};
        for (const [key, rawUser] of Object.entries(parsedV3)) {
          if (!rawUser || typeof rawUser !== 'object') continue;
          const normalizedEmail = String(rawUser.email || key).trim().toLowerCase();
          if (!normalizedEmail || normalizedEmail.endsWith('@nexus.local')) continue;

          const routines = Array.isArray(rawUser.routines)
            ? rawUser.routines
                .filter(r => r && typeof r.title === 'string' && r.title.trim())
                .map((r, i) => ({
                  id: String(r.id || `rot_mig_${Date.now()}_${i}`),
                  title: r.title.trim().slice(0, 120),
                  time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.time || '')) ? r.time : '08:00',
                  endTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.endTime || '')) ? r.endTime : '',
                  daysOfWeek: Array.isArray(r.daysOfWeek) && r.daysOfWeek.length
                    ? r.daysOfWeek.filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
                    : [0, 1, 2, 3, 4, 5, 6]
                }))
            : [];

          converted[normalizedEmail] = {
            name: String(rawUser.name || 'Usuário').trim().slice(0, 80),
            email: normalizedEmail,
            passwordSalt: rawUser.passwordSalt || null,
            pbkdf2Iterations: rawUser.pbkdf2Iterations || null,
            passwordHash: rawUser.passwordHash || null,
            createdAt: rawUser.createdAt || new Date().toISOString(),
            lgpdConsentAt: rawUser.lgpdConsentAt || new Date().toISOString(),
            tutorialSeen: Boolean(rawUser.tutorialSeen),
            routines,
            logs: rawUser.logs && typeof rawUser.logs === 'object' ? rawUser.logs : {},
            projects: Array.isArray(rawUser.projects) ? rawUser.projects : [],
            conversations: Array.isArray(rawUser.conversations) ? rawUser.conversations : [],
            agentActionLogs: Array.isArray(rawUser.agentActionLogs) ? rawUser.agentActionLogs : [],
            workoutPlan: rawUser.workoutPlan || null,
            workoutLogs: Array.isArray(rawUser.workoutLogs) ? rawUser.workoutLogs : [],
            measurementsHistory: Array.isArray(rawUser.measurementsHistory) ? rawUser.measurementsHistory : [],
            dietData: rawUser.dietData || null,
            migratedFromVersion: 'v3'
          };
        }

        localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(converted));
        const verification = JSON.parse(localStorage.getItem(STORAGE_KEY_USERS) || 'null');
        if (!verification || typeof verification !== 'object') {
          throw new Error('Falha na verificação pós-migração');
        }

        localStorage.setItem(STORAGE_KEY_MIGRATION_V3_V4, 'completed_v4_1');
        return { status: 'migrated', count: Object.keys(converted).length };
      } catch (err) {
        try { localStorage.setItem(STORAGE_KEY_MIGRATION_V3_V4, 'failed'); } catch {}
        return { status: 'error', error: err?.message || 'Erro desconhecido na migração' };
      }
    }

    function loadBackendConfig() {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_GEMINI_BACKEND) || '{}');
        return {
          ...DEFAULT_BACKEND_CONFIG,
          ...saved,
          chatEndpoint: '/api/chat',
          inviteCode: ''
        };
      } catch {
        return { ...DEFAULT_BACKEND_CONFIG };
      }
    }

    function saveBackendConfig(cfg) {
      backendConfig = { ...DEFAULT_BACKEND_CONFIG, ...cfg };
      localStorage.setItem(STORAGE_KEY_GEMINI_BACKEND, JSON.stringify(backendConfig));
      updateEngineStatusIndicator();
    }

    function updateEngineStatusIndicator() {
      const badgeText = document.getElementById('nexus-engine-badge-text');
      const dot = document.getElementById('gemini-status-dot');
      if (!badgeText || !dot) return;
      const hasInvite = Boolean(backendConfig.inviteCode && backendConfig.inviteCode.trim());
      badgeText.textContent = hasInvite ? 'Gemini Agent 🔒' : 'Gemini Agent';
      dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500';
    }

    function getLocalDateISO(dateObj = new Date()) {
      const y = dateObj.getFullYear();
      const m = String(dateObj.getMonth() + 1).padStart(2, '0');
      const d = String(dateObj.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }

    function parseLocalDate(isoStr) {
      const [y, m, d] = isoStr.split('-').map(Number);
      return new Date(y, m - 1, d);
    }

    function getWeekdayIndex(isoStr) {
      return parseLocalDate(isoStr).getDay();
    }

    function getWeekdayName(isoStr) {
      return WEEKDAY_NAMES[getWeekdayIndex(isoStr)];
    }

    function formatDisplayDate(isoStr) {
      const [y, m, d] = isoStr.split('-');
      return `${d}/${m}/${y}`;
    }

    function normalizeText(str) {
      return (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    function escapeHtml(str) {
      const div = document.createElement('div');
      div.textContent = str ?? '';
      return div.innerHTML;
    }

    function formatAssistantMarkdown(rawText) {
      const parts = String(rawText || '').split(/(```[\s\S]*?```)/g);
      return parts.map(part => {
        if (part.startsWith('```') && part.endsWith('```')) {
          const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '');
          return `<pre class="my-2 p-3 rounded-xl bg-black/85 text-emerald-200 font-mono text-xs overflow-x-auto whitespace-pre"><code>${escapeHtml(inner.trim())}</code></pre>`;
        }
        let safe = escapeHtml(part);
        safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        safe = safe.replace(/`([^`\n]+)`/g, '<code class="px-1.5 py-0.5 rounded bg-black/10 font-mono text-xs">$1</code>');
        safe = safe.replace(/\n/g, '<br>');
        return safe;
      }).join('');
    }

    // =========================================================================
    // MOTOR DE TOASTS EMPILHÁVEIS COM EFEITO ARREMESSO
    // =========================================================================
    function showToast(msg, undoCallback = null, type = 'info') {
      const stack = document.getElementById('toast-stack-container');
      if (!stack) return;

      const durationMs = typeof undoCallback === 'function' ? 6500 : 3800;
      const toastEl = document.createElement('div');
      toastEl.setAttribute('role', 'status');
      toastEl.className = 'pointer-events-auto relative overflow-hidden rounded-2xl px-4 py-3 shadow-2xl text-xs font-semibold text-white bg-zinc-900/95 border border-zinc-700/90 backdrop-blur-md flex items-center justify-between gap-3 select-none touch-pan-y ux-arc-enter';
      toastEl.style.setProperty('--toast-duration', `${durationMs}ms`);

      const accentColors = {
        info: 'bg-violet-500',
        success: 'bg-emerald-500',
        warning: 'bg-amber-500',
        error: 'bg-red-500'
      };
      const barColor = accentColors[type] || accentColors.info;

      const leftWrap = document.createElement('div');
      leftWrap.className = 'flex items-center gap-2.5 min-w-0';
      const dot = document.createElement('span');
      dot.className = `w-2 h-2 rounded-full shrink-0 ${barColor}`;
      const textSpan = document.createElement('span');
      textSpan.className = 'leading-snug';
      textSpan.textContent = msg;
      leftWrap.appendChild(dot);
      leftWrap.appendChild(textSpan);
      toastEl.appendChild(leftWrap);

      const actionsWrap = document.createElement('div');
      actionsWrap.className = 'flex items-center gap-1.5 shrink-0';

      if (typeof undoCallback === 'function') {
        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold';
        undoBtn.textContent = 'Desfazer';
        undoBtn.onclick = () => {
          dismissToastWithFling(toastEl, 120);
          undoCallback();
        };
        actionsWrap.appendChild(undoBtn);
      }

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Fechar notificação');
      closeBtn.className = 'px-1.5 py-1 rounded-lg opacity-70 hover:opacity-100';
      closeBtn.textContent = '✕';
      closeBtn.onclick = () => dismissToastWithFling(toastEl, 140);
      actionsWrap.appendChild(closeBtn);
      toastEl.appendChild(actionsWrap);

      const progressLine = document.createElement('div');
      progressLine.className = `absolute bottom-0 left-0 h-0.5 ${barColor} ux-toast-progress`;
      toastEl.appendChild(progressLine);

      let startX = 0;
      let currentDx = 0;
      let lastX = 0;
      let lastTime = 0;
      let velocityX = 0;
      let dragging = false;

      toastEl.addEventListener('pointerdown', (ev) => {
        if (ev.target.closest('button')) return;
        dragging = true;
        startX = ev.clientX;
        lastX = ev.clientX;
        lastTime = performance.now();
        toastEl.style.transition = 'none';
        toastEl.setPointerCapture(ev.pointerId);
      });

      toastEl.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        const now = performance.now();
        const dt = Math.max(1, now - lastTime);
        velocityX = (ev.clientX - lastX) / dt;
        lastX = ev.clientX;
        lastTime = now;
        currentDx = ev.clientX - startX;
        const opacity = Math.max(0.25, 1 - Math.abs(currentDx) / 220);
        const rotateDeg = currentDx * 0.04;
        toastEl.style.transform = `translate3d(${currentDx}px, 0, 0) rotate(${rotateDeg}deg)`;
        toastEl.style.opacity = String(opacity);
      });

      const endFling = () => {
        if (!dragging) return;
        dragging = false;
        if (Math.abs(currentDx) > 75 || Math.abs(velocityX) > 0.45) {
          const dir = (currentDx || velocityX) >= 0 ? 1 : -1;
          dismissToastWithFling(toastEl, dir * 340, Math.abs(velocityX));
        } else {
          toastEl.style.transition = 'transform 260ms var(--ease-spring-overshoot), opacity 200ms ease';
          toastEl.style.transform = 'translate3d(0, 0, 0) rotate(0deg)';
          toastEl.style.opacity = '1';
        }
        currentDx = 0;
        velocityX = 0;
      };

      toastEl.addEventListener('pointerup', endFling);
      toastEl.addEventListener('pointercancel', endFling);

      stack.appendChild(toastEl);
      while (stack.children.length > 4) {
        stack.firstElementChild.remove();
      }

      const autoTimer = setTimeout(() => {
        dismissToastWithFling(toastEl, 240);
      }, durationMs);
      toastEl.dataset.timerId = String(autoTimer);
    }

    function dismissToastWithFling(el, targetX = 240, speed = 0.5) {
      if (!el || el.dataset.dismissed === 'true') return;
      el.dataset.dismissed = 'true';
      clearTimeout(Number(el.dataset.timerId || 0));
      const dur = prefs.calmMode ? 0 : Math.max(140, Math.min(280, Math.round(240 / Math.max(0.5, speed))));
      el.style.transition = `transform ${dur}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${dur}ms ease`;
      el.style.transform = `translate3d(${targetX}px, -6px, 0) rotate(${targetX > 0 ? 6 : -6}deg)`;
      el.style.opacity = '0';
      setTimeout(() => el.remove(), dur + 20);
    }

    function initGlobalTooltips() {
      const tip = document.getElementById('ux-global-tooltip');
      if (!tip) return;
      let activeTarget = null;
      let showDelayTimer = null;

      const positionTooltip = (target) => {
        const text = target.getAttribute('data-tooltip');
        if (!text) return;
        tip.textContent = text;
        tip.classList.add('is-visible');
        tip.setAttribute('aria-hidden', 'false');

        const rect = target.getBoundingClientRect();
        const tipRect = tip.getBoundingClientRect();
        const margin = 8;

        let left = rect.left + rect.width / 2 - tipRect.width / 2;
        left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));

        let top = rect.top - tipRect.height - 8;
        if (top < margin) {
          top = rect.bottom + 8;
        }
        tip.style.left = `${Math.round(left)}px`;
        tip.style.top = `${Math.round(top)}px`;
      };

      const hideTooltip = () => {
        clearTimeout(showDelayTimer);
        activeTarget = null;
        tip.classList.remove('is-visible');
        tip.setAttribute('aria-hidden', 'true');
      };

      document.addEventListener('pointerover', (e) => {
        const target = e.target.closest('[data-tooltip]');
        if (!target || target === activeTarget) return;
        activeTarget = target;
        clearTimeout(showDelayTimer);
        showDelayTimer = setTimeout(() => positionTooltip(target), 260);
      });

      document.addEventListener('pointerout', (e) => {
        if (activeTarget && !e.relatedTarget?.closest?.('[data-tooltip]')) {
          hideTooltip();
        }
      });

      document.addEventListener('focusin', (e) => {
        const target = e.target.closest('[data-tooltip]');
        if (target) {
          activeTarget = target;
          positionTooltip(target);
        }
      });

      document.addEventListener('focusout', hideTooltip);
      document.addEventListener('pointerdown', hideTooltip);
      window.addEventListener('scroll', hideTooltip, { passive: true });
    }

    function pulseChangeAwareness(elementOrId) {
      const el = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
      if (!el || prefs.calmMode) return;
      el.classList.remove('ux-change-highlight', 'ux-squash-pop');
      void el.offsetWidth;
      el.classList.add('ux-change-highlight', 'ux-squash-pop');
    }

    function animateSharedElementFlip(fromEl, toEl) {
      if (!fromEl || !toEl || prefs.calmMode) return;
      try {
        const first = fromEl.getBoundingClientRect();
        const last = toEl.getBoundingClientRect();
        if (!first.width || !last.width) return;

        const dx = first.left - last.left;
        const dy = first.top - last.top;
        const sw = first.width / last.width;
        const sh = first.height / last.height;

        toEl.animate([
          { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sw}, ${sh})`, opacity: 0.7 },
          { transformOrigin: 'top left', transform: 'translate(0, 0) scale(1, 1)', opacity: 1 }
        ], {
          duration: 340,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)'
        });
      } catch (_) {}
    }

    function bytesToHex(uint8Arr) {
      return Array.from(uint8Arr).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    function hexToBytes(hexStr) {
      const bytes = new Uint8Array(hexStr.length / 2);
      for (let i = 0; i < hexStr.length; i += 2) {
        bytes[i / 2] = parseInt(hexStr.slice(i, i + 2), 16);
      }
      return bytes;
    }

    function generateRandomSaltHex(byteLen = 16) {
      const arr = new Uint8Array(byteLen);
      crypto.getRandomValues(arr);
      return bytesToHex(arr);
    }

    async function derivePbkdf2Hex(password, saltHex, iterations = PBKDF2_ITERATIONS) {
      const enc = new TextEncoder();
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveBits']
      );
      const derivedBits = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: hexToBytes(saltHex),
          iterations,
          hash: 'SHA-256'
        },
        keyMaterial,
        256
      );
      return bytesToHex(new Uint8Array(derivedBits));
    }

    async function hashSha256Legacy(text) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return bytesToHex(new Uint8Array(buf));
    }

    async function verifyUserPassword(user, plainPassword) {
      if (user.passwordSalt && user.passwordHash) {
        const usedIterations = user.pbkdf2Iterations || 100000;
        const candidate = await derivePbkdf2Hex(plainPassword, user.passwordSalt, usedIterations);
        if (candidate === user.passwordHash) {
          if (usedIterations < PBKDF2_ITERATIONS) {
            const upgradedSalt = generateRandomSaltHex(16);
            user.passwordSalt = upgradedSalt;
            user.pbkdf2Iterations = PBKDF2_ITERATIONS;
            user.passwordHash = await derivePbkdf2Hex(plainPassword, upgradedSalt, PBKDF2_ITERATIONS);
            const db = getUsersDB();
            db[user.email] = user;
            saveUsersDB(db);
          }
          return true;
        }
        return false;
      }
      if (user.passwordHash) {
        const legacyHash = await hashSha256Legacy(plainPassword);
        if (legacyHash === user.passwordHash) {
          const newSalt = generateRandomSaltHex(16);
          const newHash = await derivePbkdf2Hex(plainPassword, newSalt, PBKDF2_ITERATIONS);
          user.passwordSalt = newSalt;
          user.pbkdf2Iterations = PBKDF2_ITERATIONS;
          user.passwordHash = newHash;
          const db = getUsersDB();
          db[user.email] = user;
          saveUsersDB(db);
          return true;
        }
      }
      return false;
    }

    async function setupStaticPwaAssets() {
      const isHttpOrigin = window.location.protocol === 'http:' || window.location.protocol === 'https:';
      if (!isHttpOrigin) return;

      if ('serviceWorker' in navigator) {
        try {
          const swRes = await fetch('./sw.js', { method: 'HEAD' });
          if (swRes.ok) {
            await navigator.serviceWorker.register('./sw.js');
          }
        } catch (_) {}
      }
    }

    // =========================================================================
    // 2. MOTOR DE INÉRCIA SUAVE & PARALLAX
    // =========================================================================
    const smoothScrollState = {
      currentY: 0,
      targetY: 0,
      ease: 0.085,
      rafId: null,
      isAnimating: false
    };

    function isInertiaScrollAllowed() {
      const landingVisible = !document.getElementById('landing-screen')?.classList.contains('hidden');
      const hasOpenModal = Boolean(getActiveOpenDialog());
      const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const isTouchPrimary = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      return landingVisible && !hasOpenModal && !prefs.calmMode && !reducedMotion && !isTouchPrimary;
    }

    function runInertiaScrollLoop() {
      if (!isInertiaScrollAllowed()) {
        smoothScrollState.isAnimating = false;
        smoothScrollState.rafId = null;
        return;
      }

      const diff = smoothScrollState.targetY - smoothScrollState.currentY;
      if (Math.abs(diff) > 0.35) {
        smoothScrollState.currentY += diff * smoothScrollState.ease;
        window.scrollTo(0, smoothScrollState.currentY);
        updateParallaxAndReveal(smoothScrollState.currentY);
        smoothScrollState.rafId = requestAnimationFrame(runInertiaScrollLoop);
      } else {
        smoothScrollState.currentY = smoothScrollState.targetY;
        window.scrollTo(0, smoothScrollState.currentY);
        updateParallaxAndReveal(smoothScrollState.currentY);
        smoothScrollState.isAnimating = false;
        smoothScrollState.rafId = null;
      }
    }

    function initInertiaSmoothScroll() {
      window.addEventListener('wheel', (e) => {
        if (!isInertiaScrollAllowed()) return;
        e.preventDefault();

        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        if (!smoothScrollState.isAnimating) {
          smoothScrollState.currentY = window.scrollY || window.pageYOffset || 0;
          smoothScrollState.targetY = smoothScrollState.currentY;
        }

        let delta = e.deltaY;
        if (e.deltaMode === 1) delta *= 36;
        else if (e.deltaMode === 2) delta *= window.innerHeight;

        smoothScrollState.targetY = Math.max(0, Math.min(maxScroll, smoothScrollState.targetY + delta));

        if (!smoothScrollState.isAnimating) {
          smoothScrollState.isAnimating = true;
          smoothScrollState.rafId = requestAnimationFrame(runInertiaScrollLoop);
        }
      }, { passive: false });

      window.addEventListener('scroll', () => {
        const actualY = window.scrollY || window.pageYOffset || 0;
        updateBackToTopVisibility(actualY);
        if (!smoothScrollState.isAnimating) {
          smoothScrollState.currentY = actualY;
          smoothScrollState.targetY = actualY;
          updateParallaxAndReveal(actualY);
        }
      }, { passive: true });
    }

    function updateBackToTopVisibility(scrollY) {
      const btn = document.getElementById('back-to-top-btn');
      if (!btn) return;
      const shouldShow = scrollY > 280;
      btn.classList.toggle('hidden', !shouldShow);
    }

    function scrollToPageTop() {
      if (isInertiaScrollAllowed()) {
        if (!smoothScrollState.isAnimating) {
          smoothScrollState.currentY = window.scrollY || window.pageYOffset || 0;
        }
        smoothScrollState.targetY = 0;
        if (!smoothScrollState.isAnimating) {
          smoothScrollState.isAnimating = true;
          smoothScrollState.rafId = requestAnimationFrame(runInertiaScrollLoop);
        }
      } else {
        window.scrollTo({ top: 0, behavior: prefs.calmMode ? 'auto' : 'smooth' });
      }
      const appView = document.querySelector('#app-screen > div > div:not(.hidden)');
      if (appView && typeof appView.scrollTo === 'function') {
        appView.scrollTo({ top: 0, behavior: prefs.calmMode ? 'auto' : 'smooth' });
      }
    }

    function toggleLandingDropdown(e) {
      e.stopPropagation();
      const menu = document.getElementById('landing-dropdown-menu');
      const btn = document.getElementById('landing-dropdown-btn');
      const chev = document.getElementById('landing-dropdown-chevron');
      if (!menu) return;
      const willOpen = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !willOpen);
      if (btn) btn.setAttribute('aria-expanded', String(willOpen));
      if (chev) chev.style.transform = willOpen ? 'rotate(180deg)' : 'rotate(0deg)';
    }

    function closeLandingDropdown() {
      const menu = document.getElementById('landing-dropdown-menu');
      const btn = document.getElementById('landing-dropdown-btn');
      const chev = document.getElementById('landing-dropdown-chevron');
      if (menu) menu.classList.add('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      if (chev) chev.style.transform = 'rotate(0deg)';
    }

    function smoothAnchorScroll(e, targetId) {
      const targetEl = document.getElementById(targetId);
      if (!targetEl) return;
      e.preventDefault();

      const headerOffset = 68;
      const rectTop = targetEl.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0);
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const destY = Math.max(0, Math.min(maxScroll, rectTop - headerOffset));

      if (isInertiaScrollAllowed()) {
        if (!smoothScrollState.isAnimating) {
          smoothScrollState.currentY = window.scrollY || window.pageYOffset || 0;
        }
        smoothScrollState.targetY = destY;
        if (!smoothScrollState.isAnimating) {
          smoothScrollState.isAnimating = true;
          smoothScrollState.rafId = requestAnimationFrame(runInertiaScrollLoop);
        }
      } else {
        window.scrollTo({ top: destY, behavior: prefs.calmMode ? 'auto' : 'smooth' });
      }
    }

    function updateParallaxAndReveal(y) {
      if (!prefs.calmMode) {
        const orb1 = document.getElementById('parallax-orb-1');
        const orb2 = document.getElementById('parallax-orb-2');
        if (orb1) orb1.style.transform = `translate3d(0, ${y * 0.16}px, 0)`;
        if (orb2) orb2.style.transform = `translate3d(0, ${y * 0.12}px, 0)`;
      }
      triggerScrollRevealCheck();
    }

    function goToLanding() {
      closeTutorial(false);
      document.getElementById('landing-screen').classList.remove('hidden');
      document.getElementById('auth-screen').classList.add('hidden');
      document.getElementById('app-screen').classList.add('hidden');
      smoothScrollState.currentY = window.scrollY || 0;
      smoothScrollState.targetY = smoothScrollState.currentY;
      renderLandingFaq();
      startShowcaseAutoplay();
      triggerScrollRevealCheck();
    }

      function goToAuth(tab = 'login') {
      stopShowcaseAutoplay();
      closeTutorial(false);
      document.getElementById('landing-screen').classList.add('hidden');
      document.getElementById('auth-screen').classList.remove('hidden');
      document.getElementById('app-screen').classList.add('hidden');
      switchAuthTab(tab);
    }

    function updateLastUsedAuthBadge() {
      const lastMethod = localStorage.getItem(STORAGE_KEY_LAST_AUTH_METHOD);
      ['apple', 'google', 'email'].forEach(method => {
        const badge = document.getElementById(`badge-last-${method}`);
        if (badge) {
          badge.classList.toggle('hidden', lastMethod !== method);
        }
      });
    }

    function recordLastAuthMethod(method) {
      localStorage.setItem(STORAGE_KEY_LAST_AUTH_METHOD, method);
      updateLastUsedAuthBadge();
    }

    function backToAuthMethods() {
      hideAuthFeedback();
      document.getElementById('auth-methods-view')?.classList.remove('hidden');
      document.getElementById('auth-email-step')?.classList.add('hidden');
      updateLastUsedAuthBadge();
    }

    function openEmailAuthStep(mode = 'login') {
      hideAuthFeedback();
      document.getElementById('auth-methods-view')?.classList.add('hidden');
      document.getElementById('auth-email-step')?.classList.remove('hidden');
      switchAuthTab(mode);
    }

    function toggleEmailAuthMode() {
      const loginHidden = document.getElementById('login-form').classList.contains('hidden');
      switchAuthTab(loginHidden ? 'login' : 'register');
    }

    // =========================================================================
    // AUTENTICAÇÃO OAUTH REAL
    // =========================================================================
    async function continueWithProvider(provider) {
      hideAuthFeedback();
      if (checkLockoutStatus()) return;

      const label = provider === 'apple' ? 'Apple' : 'Google';
      const endpoint = OAUTH_ENDPOINTS[provider];
      const btnId = provider === 'apple' ? 'btn-oauth-apple' : 'btn-oauth-google';
      const btn = document.getElementById(btnId);

      if (!endpoint) {
        showAuthFeedback(`Provedor ${label} não configurado.`);
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.style.opacity = '0.7';
      }

      recordLastAuthMethod(provider);
      window.location.assign(endpoint);
    }

    async function hydrateAuthenticatedServerSession() {
      const isHttpOrigin = window.location.protocol === 'http:' || window.location.protocol === 'https:';
      if (!isHttpOrigin) return null;

      try {
        const res = await fetch(OAUTH_ENDPOINTS.session, {
          method: 'GET',
          credentials: 'include',
          headers: { 'Accept': 'application/json' }
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data || !data.authenticated || !data.user || !data.user.id) return null;

        serverAuthenticatedUser = data.user;
        const accountKey = `oauth_${data.user.provider || 'server'}_${data.user.id}`;
        const db = getUsersDB();
        if (!db[accountKey]) {
          db[accountKey] = {
            id: data.user.id,
            name: data.user.name || 'Usuário',
            email: data.user.email || `${data.user.provider || 'conta'} verificada`,
            authProvider: data.user.provider || 'oauth',
            csrfToken: data.csrfToken || null,
            createdAt: new Date().toISOString(),
            lgpdConsentAt: new Date().toISOString(),
            tutorialSeen: false,
            routines: [],
            logs: {},
            projects: [],
            conversations: [],
            agentActionLogs: [],
            workoutPlan: null,
            workoutLogs: [],
            measurementsHistory: [],
            dietData: null
          };
        } else {
          db[accountKey].name = data.user.name || db[accountKey].name;
          db[accountKey].csrfToken = data.csrfToken || db[accountKey].csrfToken;
        }
        saveUsersDB(db);
        setActiveSession(accountKey);
        return db[accountKey];
      } catch {
        return null;
      }
    }

    function initScrollRevealAndParallax() {
      const revealEls = document.querySelectorAll('.scroll-reveal');
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              io.unobserve(entry.target);
            }
          });
        }, { threshold: 0.1 });
        revealEls.forEach(el => io.observe(el));
      } else {
        revealEls.forEach(el => el.classList.add('is-visible'));
      }
      initInertiaSmoothScroll();
    }

    function triggerScrollRevealCheck() {
      document.querySelectorAll('.scroll-reveal:not(.is-visible)').forEach(el => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.92) {
          el.classList.add('is-visible');
        }
      });
    }

    // =========================================================================
    // 3. VITRINE INTERATIVA & FAQ
    // =========================================================================
    const SHOWCASE_SLIDES = [
      {
        windowLabel: 'nexus.app/gemini-agent',
        caption: 'Google Gemini Function Calling oficial com validação estrita de parâmetros, allowlist e autorização explícita antes de alterar dados.',
        html: `
          <div class="space-y-3 text-xs ux-arc-enter">
            <div class="p-3.5 rounded-2xl bg-violet-600/30 border border-violet-400/40 ml-auto max-w-[85%] text-white">
              Adicione estudar Java às 19:00 de segunda a sexta.
            </div>
            <div class="p-4 rounded-2xl bg-black/50 border border-white/10 max-w-[92%] space-y-2.5 text-zinc-200">
              <p class="font-bold text-violet-300">NEXUS • FUNCTION CALLING VALIDADO (create_task)</p>
              <p>Preparei o hábito <strong>"Estudar Java" às 19:00 (Seg–Sex)</strong>. Autorize abaixo para gravar na sua agenda:</p>
              <div class="flex flex-wrap gap-2 pt-1">
                <span class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold">✓ Autorizar ação</span>
                <span class="px-3 py-1.5 rounded-xl bg-white/10 text-zinc-300">Cancelar</span>
              </div>
            </div>
          </div>
        `
      },
      {
        windowLabel: 'nexus.app/modo-visual-tea-tdah',
        caption: 'Modo "Dia Difícil" sem cobranças + Rotina Visual Passo a Passo com pictogramas grandes e temporizador.',
        html: `
          <div class="space-y-3 text-xs ux-arc-enter">
            <div class="p-4 rounded-2xl bg-black/50 border border-cyan-400/30 text-center space-y-2">
              <span class="text-4xl block">📚</span>
              <p class="font-bold text-base text-white">Passo 1 de 2: Estudar 15 minutos</p>
              <p class="font-mono text-2xl text-cyan-300 font-bold">15:00</p>
              <p class="text-zinc-300">Um passo de cada vez, sem sobrecarga sensorial.</p>
            </div>
          </div>
        `
      },
      {
        windowLabel: 'nexus.app/seguranca-nutri-treino',
        caption: 'Bloqueio estruturado de 8 alérgenos, porções alinhadas à meta kcal e treino adaptado à dor.',
        html: `
          <div class="p-4 rounded-2xl bg-black/50 border border-white/10 space-y-2 text-xs text-zinc-200 ux-arc-enter">
            <p class="font-bold text-emerald-300">MOTOR DE SEGURANÇA ATIVO</p>
            <p>• Alérgenos bloqueados automaticamente (Amendoim ≠ Castanhas, Ovo, Leite, Glúten, Soja, Peixe, Frutos do mar).</p>
            <p>• Treino adaptado: substitui impacto em caso de dor no joelho, lombar ou ombro.</p>
          </div>
        `
      },
      {
        windowLabel: 'nexus.app/seguranca-lgpd',
        caption: 'Autenticação OAuth real com cookies HttpOnly, migração v3→v4 automática e auditoria completa de ações.',
        html: `
          <div class="p-4 rounded-2xl bg-black/50 border border-white/10 space-y-2 text-xs text-zinc-200 ux-arc-enter">
            <p class="font-bold text-amber-300">SEGURANÇA & GOVERNANÇA LGPD</p>
            <p>• Sessão protegida por backend seguro e PBKDF2 600k iterações para contas locais.</p>
            <p>• Detecção de crise emocional exibe CVV 188 e SAMU 192 em destaque imediato.</p>
            <p>• Histórico de ações auditável e exportação de relatório PDF consentida.</p>
          </div>
        `
      }
    ];

    let currentShowcaseIdx = 0;
    let showcaseInterval = null;

    function selectShowcaseStep(idx) {
      currentShowcaseIdx = idx;
      const slide = SHOWCASE_SLIDES[idx];
      if (!slide) return;

      const stage = document.getElementById('showcase-stage');
      const winLabel = document.getElementById('showcase-window-label');
      const caption = document.getElementById('showcase-caption');
      if (stage) stage.innerHTML = slide.html;
      if (winLabel) winLabel.textContent = slide.windowLabel;
      if (caption) caption.textContent = slide.caption;

      SHOWCASE_SLIDES.forEach((_, i) => {
        const bar = document.getElementById(`showcase-bar-${i}`);
        const title = document.getElementById(`showcase-title-${i}`);
        if (bar) {
          bar.classList.remove('showcase-progress-active');
          bar.style.width = i < idx ? '100%' : '0%';
          if (i === idx) {
            void bar.offsetWidth;
            bar.classList.add('showcase-progress-active');
          }
        }
        if (title) {
          title.className = i === idx
            ? 'text-base sm:text-lg font-semibold text-white transition'
            : 'text-base sm:text-lg font-medium text-zinc-400 group-hover:text-zinc-200 transition';
        }
      });

      if (showcaseInterval) {
        clearInterval(showcaseInterval);
        showcaseInterval = setInterval(() => {
          selectShowcaseStep((currentShowcaseIdx + 1) % SHOWCASE_SLIDES.length);
        }, 6000);
      }
    }

    function startShowcaseAutoplay() {
      stopShowcaseAutoplay();
      selectShowcaseStep(0);
      showcaseInterval = setInterval(() => {
        selectShowcaseStep((currentShowcaseIdx + 1) % SHOWCASE_SLIDES.length);
      }, 6000);
    }

    function stopShowcaseAutoplay() {
      if (showcaseInterval) {
        clearInterval(showcaseInterval);
        showcaseInterval = null;
      }
    }

    const LANDING_FAQS = [
      { q: 'O Nexus substitui médico, psicólogo, nutricionista ou personal trainer?', a: 'Não. As sugestões de rotina, treino e alimentação são educativas e organizacionais. Para diagnósticos, prescrições ou condições clínicas, procure sempre um profissional habilitado (CRM, CRP, CRN ou CREF).' },
      { q: 'Meus dados ficam protegidos e em conformidade com a LGPD?', a: 'Sim. Suas preferências e dados locais ficam no navegador e você pode exportar backup JSON ou excluir definitivamente sua conta e registros a qualquer momento (Art. 18 da LGPD).' },
      { q: 'O Agente Gemini altera minha rotina sem a minha permissão?', a: 'Nunca. Toda alteração proposta pela IA passa por um cartão de autorização explícita para você revisar e aprovar antes de ser gravada na sua agenda.' },
      { q: 'Como funciona a acessibilidade e o suporte a TEA/TDAH?', a: 'O Nexus inclui alto contraste, fonte para dislexia (Lexend), régua e máscara de leitura, modo calmo sem animações, leitura em voz alta (TTS), VLibras, Modo Dia Difícil e Rotina Visual Passo a Passo com temporizador.' },
      { q: 'Consigo ler arquivos PDF e Word (DOCX) direto no chat?', a: 'Sim. O navegador extrai o texto localmente usando PDF.js e Mammoth.js para que você possa visualizar o conteúdo ou pedir resumos e tarefas ao agente.' },
      { q: 'Preciso cadastrar meu cartão para usar a aba Faturas do Cartão?', a: 'Não. O cadastro do cartão é 100% opcional e fica salvo apenas localmente no seu navegador. Você pode registrar gastos e assinaturas mensais normalmente.' }
    ];

    function renderLandingFaq() {
      const container = document.getElementById('landing-faq-list');
      if (!container) return;
      container.innerHTML = LANDING_FAQS.map((item, idx) => `
        <div class="rounded-2xl border border-white/10 bg-[#181922] overflow-hidden">
          <button type="button" onclick="toggleFaqItem(${idx})" aria-expanded="false" id="faq-btn-${idx}" class="w-full min-h-[48px] px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-white/5">
            <span class="font-semibold text-sm text-white">${escapeHtml(item.q)}</span>
            <span id="faq-icon-${idx}" class="text-xl text-violet-400 font-bold shrink-0">+</span>
          </button>
          <div id="faq-body-${idx}" class="hidden px-5 pb-4 text-xs sm:text-sm text-zinc-300 leading-relaxed border-t border-white/10 pt-3">
            ${escapeHtml(item.a)}
          </div>
        </div>
      `).join('');
    }

    function toggleFaqItem(idx) {
      const body = document.getElementById(`faq-body-${idx}`);
      const icon = document.getElementById(`faq-icon-${idx}`);
      const btn = document.getElementById(`faq-btn-${idx}`);
      if (!body) return;
      const isHidden = body.classList.contains('hidden');
      body.classList.toggle('hidden', !isHidden);
      if (icon) icon.textContent = isHidden ? '−' : '+';
      if (btn) btn.setAttribute('aria-expanded', String(isHidden));
    }

    function setFeedbackRating(stars) {
      selectedFeedbackRating = stars;
      document.querySelectorAll('.fb-star-btn').forEach(btn => {
        const val = Number(btn.getAttribute('data-star'));
        if (val === stars) {
          btn.className = 'fb-star-btn min-h-[36px] px-3 py-1.5 rounded-lg border border-violet-500 bg-violet-600/30 text-amber-300 font-bold';
        } else {
          btn.className = 'fb-star-btn min-h-[36px] px-3 py-1.5 rounded-lg border border-white/15 bg-black/30 text-amber-400 font-bold';
        }
      });
    }

    async function submitUserFeedback(e) {
      e.preventDefault();
      const author = (document.getElementById('fb-author').value.trim() || 'Anônimo').slice(0, 80);
      const category = document.getElementById('fb-category').value;
      const message = document.getElementById('fb-message').value.trim().slice(0, 1500);
      if (!message) return;

      const submitBtn = document.getElementById('fb-submit-btn');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Enviando...';
      }

      const payload = {
        id: 'fb_' + Date.now(),
        author,
        category,
        rating: selectedFeedbackRating,
        message,
        createdAt: new Date().toISOString()
      };

      const savedLocal = JSON.parse(localStorage.getItem(STORAGE_KEY_FEEDBACKS) || '[]');
      savedLocal.push(payload);
      localStorage.setItem(STORAGE_KEY_FEEDBACKS, JSON.stringify(savedLocal));

      let apiStatusText = 'O feedback foi salvo localmente neste navegador.';
      try {
        const res = await fetch(FEEDBACK_API_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          apiStatusText = 'Feedback registrado no servidor com sucesso!';
        }
      } catch (_) {}

      const subject = encodeURIComponent(`[Nexus Feedback] ${category} (${selectedFeedbackRating}/5)`);
      const body = encodeURIComponent(`De: ${author}\nCategoria: ${category}\nNota: ${selectedFeedbackRating}/5\n\nMensagem:\n${message}`);
      const mailtoHref = `mailto:${FEEDBACK_CONTACT_EMAIL}?subject=${subject}&body=${body}`;

      document.getElementById('fb-mailto-link').href = mailtoHref;
      document.getElementById('fb-success-detail').textContent = `${apiStatusText} Você também pode enviar uma cópia manual pelo seu aplicativo de e-mail.`;
      openAnimatedModal('feedback-status-modal');

      e.target.reset();
      setFeedbackRating(5);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Enviar feedback →';
      }
    }

    function closeFeedbackStatusModal() {
      closeAnimatedModal('feedback-status-modal');
    }

    // =========================================================================
    // 4. PREFERÊNCIAS, ACESSIBILIDADE E POPOVER RÁPIDO
    // =========================================================================
    function loadPrefs() {
      try {
        return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(STORAGE_KEY_PREFS) || '{}') };
      } catch {
        return { ...DEFAULT_PREFS };
      }
    }

    function savePrefs() {
      localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
      applyPrefsToDOM();
    }

    function applyPrefsToDOM() {
      const root = document.documentElement;
      root.setAttribute('data-palette', prefs.palette);
      root.setAttribute('data-high-contrast', String(prefs.highContrast));
      root.setAttribute('data-dyslexia', String(prefs.dyslexiaFont));
      root.setAttribute('data-calm-mode', String(prefs.calmMode));
      root.style.setProperty('--font-scale', prefs.fontScale);

      document.getElementById('reading-ruler').style.display = prefs.readingRuler ? 'block' : 'none';
      document.getElementById('reading-mask-top').style.display = prefs.readingMask ? 'block' : 'none';
      document.getElementById('reading-mask-bottom').style.display = prefs.readingMask ? 'block' : 'none';

      const vlContainer = document.getElementById('vlibras-root');
      if (vlContainer) {
        if (prefs.vlibrasEnabled) {
          vlContainer.classList.remove('hidden');
          ensureVLibrasScriptLoaded();
        } else {
          vlContainer.classList.add('hidden');
        }
      }

      if (prefs.cookieConsent === null) {
        document.getElementById('cookie-banner').classList.remove('hidden');
      } else {
        document.getElementById('cookie-banner').classList.add('hidden');
      }

      updateQuickPaletteCheckmarks();
    }

        // =========================================================================
    // LEITOR DE INTERFACE INTEGRADO (NARRAÇÃO DE CLIQUES E FOCO PARA PCD VISUAL)
    // =========================================================================
    let lastNarratedStamp = '';

    function speakInterfaceElement(text) {
      if (!prefs.screenReaderAssist || !('speechSynthesis' in window)) return;
      const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 220);
      if (!clean) return;

      const stamp = `${clean}_${Math.floor(Date.now() / 600)}`;
      if (stamp === lastNarratedStamp) return;
      lastNarratedStamp = stamp;

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = 'pt-BR';
        utter.rate = 1.08;
        window.speechSynthesis.speak(utter);
      } catch (_) {}
    }

    function describeTargetForScreenReader(el) {
      if (!el || el === document.body || el === document.documentElement) return '';

      const interactive = el.closest('button, a, input, select, textarea, [role="button"], [role="tab"], label');
      const target = interactive || el;

      const aria = target.getAttribute?.('aria-label') || target.getAttribute?.('title') || '';
      const tag = target.tagName?.toLowerCase() || '';

      if (tag === 'input') {
        const type = (target.type || 'text').toLowerCase();
        const labelEl = target.id ? document.querySelector(`label[for="${target.id}"]`) : target.closest('label');
        const labelTxt = aria || labelEl?.innerText || target.placeholder || 'Campo de texto';
        if (type === 'checkbox' || type === 'radio') {
          return `${labelTxt}, ${target.checked ? 'marcado' : 'desmarcado'}`;
        }
        return `Campo ${labelTxt}`;
      }

      if (tag === 'select') {
        const selectedTxt = target.options?.[target.selectedIndex]?.text || '';
        return `Seletor ${aria || 'opções'}, selecionado: ${selectedTxt}`;
      }

      if (tag === 'textarea') {
        return `Área de texto ${aria || target.placeholder || ''}`;
      }

      if (tag === 'button' || target.getAttribute?.('role') === 'button') {
        const btnText = aria || target.innerText || 'Botão';
        const pressed = target.getAttribute?.('aria-pressed');
        const expanded = target.getAttribute?.('aria-expanded');
        let state = '';
        if (pressed === 'true') state = ', ativado';
        else if (pressed === 'false') state = ', desativado';
        else if (expanded === 'true') state = ', expandido';
        else if (expanded === 'false') state = ', recolhido';
        return `Botão ${btnText}${state}`;
      }

      const rawText = (aria || target.innerText || '').trim();
      if (rawText && rawText.length <= 180) {
        return rawText;
      }
      return '';
    }

    document.addEventListener('click', (e) => {
      if (!prefs.screenReaderAssist) return;
      const desc = describeTargetForScreenReader(e.target);
      if (desc) speakInterfaceElement(desc);
    }, true);

    document.addEventListener('focusin', (e) => {
      if (!prefs.screenReaderAssist) return;
      const desc = describeTargetForScreenReader(e.target);
      if (desc) speakInterfaceElement(desc);
    }, true);

    function ensureVLibrasScriptLoaded() {
      if (window.__nexusVlibrasLoaded) return;
      window.__nexusVlibrasLoaded = true;
      const script = document.createElement('script');
      script.src = 'https://vlibras.gov.br/app/vlibras-plugin.js';
      script.async = true;
      script.onload = () => {
        try {
          if (window.VLibras && window.VLibras.Widget) {
            new window.VLibras.Widget('https://vlibras.gov.br/app');
          }
        } catch (_) {}
      };
      document.body.appendChild(script);
    }

       function acceptAllCookies() {
      saveCookiePreferences('all');
    }

    function saveCookiePreferences(level = 'all') {
      prefs.cookieConsent = level; // 'all' ou 'essential'
      savePrefs();
      document.getElementById('cookie-banner')?.classList.add('hidden');
      showToast(
        level === 'all'
          ? 'Preferências de privacidade e cookies salvas.'
          : 'Apenas cookies essenciais de segurança mantidos.',
        null,
        'success'
      );
    }

    function openPrivacyPolicyModal(targetSection = null, ev = null) {
      const toggle = document.getElementById('pp-opt-prefs-toggle');
      if (toggle) {
        toggle.checked = prefs.cookieConsent !== 'essential';
      }
      openAnimatedModal('privacy-policy-modal', ev);
      if (targetSection === 'cookies') {
        setTimeout(() => scrollPrivacySection('pp-cookies'), 120);
      } else if (targetSection) {
        setTimeout(() => scrollPrivacySection(targetSection), 120);
      }
    }

    function closePrivacyPolicyModal() {
      closeAnimatedModal('privacy-policy-modal');
    }

    function scrollPrivacySection(sectionId) {
      const container = document.getElementById('privacy-scroll-area');
      const target = document.getElementById(sectionId);
      if (!container || !target) return;
      container.scrollTo({
        top: target.offsetTop - container.offsetTop - 16,
        behavior: prefs.calmMode ? 'auto' : 'smooth'
      });
    }

    function applyPrivacyModalChoices() {
      const allowOptional = Boolean(document.getElementById('pp-opt-prefs-toggle')?.checked);
      saveCookiePreferences(allowOptional ? 'all' : 'essential');
      closePrivacyPolicyModal();
    }

    document.addEventListener('pointermove', (e) => {
      if (prefs.readingRuler) {
        document.getElementById('reading-ruler').style.top = e.clientY + 'px';
      }
      if (prefs.readingMask) {
        const band = 95;
        const topH = Math.max(0, e.clientY - band / 2);
        const botTop = e.clientY + band / 2;
        const topEl = document.getElementById('reading-mask-top');
        const botEl = document.getElementById('reading-mask-bottom');
        topEl.style.top = '0px';
        topEl.style.height = topH + 'px';
        botEl.style.top = botTop + 'px';
        botEl.style.height = Math.max(0, window.innerHeight - botTop) + 'px';
      }
    });

    function toggleGeminiSettingsPopover(e) {
      e.stopPropagation();
      const pop = document.getElementById('gemini-settings-popover');
      const btn = document.getElementById('gemini-gear-btn');
      if (!pop) return;
      const willOpen = pop.classList.contains('hidden');
      pop.classList.toggle('hidden', !willOpen);
      if (btn) btn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        updateQuickPaletteCheckmarks();
      } else {
        document.getElementById('gemini-theme-submenu')?.classList.add('hidden');
        document.getElementById('gemini-theme-btn')?.setAttribute('aria-expanded', 'false');
      }
    }

    function closeGeminiSettingsPopover() {
      const pop = document.getElementById('gemini-settings-popover');
      const btn = document.getElementById('gemini-gear-btn');
      const sub = document.getElementById('gemini-theme-submenu');
      if (pop) pop.classList.add('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      if (sub) sub.classList.add('hidden');
      document.getElementById('gemini-theme-btn')?.setAttribute('aria-expanded', 'false');
    }

    function toggleGeminiThemeSubmenu(e) {
      e.stopPropagation();
      const sub = document.getElementById('gemini-theme-submenu');
      const btn = document.getElementById('gemini-theme-btn');
      if (!sub) return;
      const willOpen = sub.classList.contains('hidden');
      sub.classList.toggle('hidden', !willOpen);
      if (btn) btn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) updateQuickPaletteCheckmarks();
    }

    function setQuickPalette(val) {
      if (val === 'contraste') {
        prefs.highContrast = true;
      } else {
        prefs.highContrast = false;
        prefs.palette = val;
      }
      savePrefs();
      const labels = {
        padrao: 'Padrão Claro',
        escuro: 'Modo Escuro',
        suave: 'Verde Suave',
        sepia: 'Sépia Calmo',
        contraste: 'Alto Contraste'
      };
      showToast(`Tema alterado para ${labels[val] || val}.`, null, 'success');
    }

    function updateQuickPaletteCheckmarks() {
      const activeKey = prefs.highContrast ? 'contraste' : prefs.palette;
      ['padrao', 'escuro', 'suave', 'sepia', 'contraste'].forEach(k => {
        const el = document.getElementById(`pal-check-${k}`);
        if (el) el.classList.toggle('hidden', k !== activeKey);
      });
    }

    function openShortcutsModal(ev = null) {
      openAnimatedModal('shortcuts-modal', ev);
    }

    function closeShortcutsModal() {
      closeAnimatedModal('shortcuts-modal');
    }

    let currentHistoryModalTab = 'convs';
    function openNexusHistoryModal(ev = null) {
      currentHistoryModalTab = 'convs';
      const searchEl = document.getElementById('nh-search-input');
      if (searchEl) searchEl.value = '';
      switchHistoryModalTab('convs');
      openAnimatedModal('nexus-history-modal', ev);
    }

    function closeNexusHistoryModal() {
      closeAnimatedModal('nexus-history-modal');
    }

    function switchHistoryModalTab(tab) {
      currentHistoryModalTab = tab;
      const convBtn = document.getElementById('nh-tab-convs');
      const actBtn = document.getElementById('nh-tab-actions');
      const searchWrap = document.getElementById('nh-search-wrap');
      if (tab === 'convs') {
        if (convBtn) convBtn.className = 'min-h-[34px] px-3.5 py-1.5 rounded-xl bg-violet-700 text-white text-xs font-semibold';
        if (actBtn) actBtn.className = 'min-h-[34px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold';
        if (searchWrap) searchWrap.classList.remove('hidden');
        renderNexusHistoryModalList(document.getElementById('nh-search-input')?.value || '');
      } else {
        if (actBtn) actBtn.className = 'min-h-[34px] px-3.5 py-1.5 rounded-xl bg-violet-700 text-white text-xs font-semibold';
        if (convBtn) convBtn.className = 'min-h-[34px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold';
        if (searchWrap) searchWrap.classList.add('hidden');
        renderAgentAuditLogsInModal();
      }
    }

    function renderAgentAuditLogsInModal() {
      const list = document.getElementById('nh-modal-list');
      const user = getCurrentUser();
      if (!list || !user) return;
      const logs = Array.isArray(user.agentActionLogs) ? user.agentActionLogs : [];
      if (!logs.length) {
        list.innerHTML = `<div class="p-6 text-center text-xs rounded-2xl border" style="background-color: var(--bg-input); border-color: var(--border-color); color: var(--text-secondary);">Nenhuma ação do agente registrada ainda. Quando você autorizar alterações propostas pelo Gemini, elas aparecerão aqui para auditoria.</div>`;
        return;
      }
      list.innerHTML = [...logs].reverse().map(l => `
        <div class="p-3 rounded-2xl border space-y-1 text-xs" style="background-color: var(--bg-input); border-color: var(--border-color);">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-violet-600">${escapeHtml(l.tool)}</span>
            <span class="text-[11px] opacity-70">${escapeHtml(new Date(l.timestamp).toLocaleString('pt-BR'))}</span>
          </div>
          <p class="font-medium">${escapeHtml(l.summary)}</p>
          <p class="text-[11px] opacity-70">Status: <strong>${escapeHtml(l.status)}</strong></p>
        </div>
      `).join('');
    }

    function renderNexusHistoryModalList(query = '') {
      const list = document.getElementById('nh-modal-list');
      const user = getCurrentUser();
      if (!list || !user) return;
      const q = normalizeText(query.trim());
      const convs = (user.conversations || []).filter(c => {
        if (!q) return true;
        if (normalizeText(c.title).includes(q)) return true;
        return (c.messages || []).some(m => normalizeText(m.content).includes(q));
      });

      if (!convs.length) {
        list.innerHTML = `<div class="p-6 text-center text-xs rounded-2xl border" style="background-color: var(--bg-input); border-color: var(--border-color); color: var(--text-secondary);">Nenhuma conversa encontrada${q ? ` para "${escapeHtml(query)}"` : ''}.</div>`;
        return;
      }

      list.innerHTML = convs.map(c => {
        const msgCount = (c.messages || []).length;
        const proj = c.projectId ? (user.projects || []).find(p => p.id === c.projectId) : null;
        return `
          <div class="p-3 rounded-2xl border flex items-center justify-between gap-3 hover:border-violet-500 transition" style="background-color: var(--bg-input); border-color: var(--border-color);">
            <button type="button" onclick="openConversation('${c.id}'); closeNexusHistoryModal();" class="flex-1 text-left min-w-0">
              <p class="text-xs font-bold truncate">${escapeHtml(c.title || 'Conversa sem título')}</p>
              <p class="text-[11px] opacity-75 mt-0.5 truncate">
                ${msgCount} mensage${msgCount === 1 ? 'm' : 'ns'}${proj ? ` • Projeto: ${escapeHtml(proj.name)}` : ''}
              </p>
            </button>
            <button type="button" onclick="deleteConversationById('${c.id}')" aria-label="Excluir conversa" class="min-w-[32px] min-h-[32px] rounded-lg hover:bg-red-500/15 text-red-600 text-xs font-bold shrink-0">✕</button>
          </div>
        `;
      }).join('');
    }

    function deleteConversationById(id) {
      const user = getCurrentUser();
      if (!user) return;
      user.conversations = (user.conversations || []).filter(c => c.id !== id);
      if (activeConversationId === id) {
        activeConversationId = user.conversations[0]?.id || null;
      }
      saveCurrentUser(user);
      renderConversationList();
      renderActiveConversation();
      renderNexusHistoryModalList(document.getElementById('nh-search-input')?.value || '');
      showToast('Conversa removida.', null, 'info');
    }

    // =========================================================================
    // 5. MOTOR DE ARCO E FOCO PARA MODAIS
    // =========================================================================
    const FOCUSABLE_SELECTOR = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function getActiveOpenDialog() {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
      const openDialogs = dialogs.filter(d => !d.classList.contains('hidden'));
      return openDialogs.length ? openDialogs[openDialogs.length - 1] : null;
    }

    function captureModalFocusOrigin() {
      lastFocusedElementBeforeModal = document.activeElement;
    }

    function restoreModalFocusOrigin() {
      if (lastFocusedElementBeforeModal && typeof lastFocusedElementBeforeModal.focus === 'function') {
        setTimeout(() => {
          try { lastFocusedElementBeforeModal.focus(); } catch (_) {}
        }, 10);
      }
    }

    function openAnimatedModal(modalId, originEvent = null) {
      const modal = document.getElementById(modalId);
      if (!modal) return;
      captureModalFocusOrigin();

      const panel = modal.querySelector('.ux-modal-panel');
      if (panel && !prefs.calmMode) {
        let ox = window.innerWidth / 2;
        let oy = window.innerHeight / 2;
        if (originEvent && typeof originEvent.clientX === 'number' && (originEvent.clientX || originEvent.clientY)) {
          ox = originEvent.clientX;
          oy = originEvent.clientY;
        } else if (lastFocusedElementBeforeModal && typeof lastFocusedElementBeforeModal.getBoundingClientRect === 'function') {
          const r = lastFocusedElementBeforeModal.getBoundingClientRect();
          if (r.width || r.height) {
            ox = r.left + r.width / 2;
            oy = r.top + r.height / 2;
          }
        }
        const dx = Math.max(-180, Math.min(180, (ox - window.innerWidth / 2) * 0.35));
        const dy = Math.max(-140, Math.min(140, (oy - window.innerHeight / 2) * 0.35));
        panel.style.setProperty('--arc-dx', `${dx}px`);
        panel.style.setProperty('--arc-dy', `${dy}px`);
      }

      modal.classList.remove('hidden');
      requestAnimationFrame(() => {
        modal.classList.add('is-entering');
      });

      const firstFocus = modal.querySelector(FOCUSABLE_SELECTOR);
      if (firstFocus) setTimeout(() => firstFocus.focus(), 60);
    }

    function closeAnimatedModal(modalId, restoreFocus = true) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  modal.classList.remove('is-entering');
  const delay = prefs.calmMode ? 0 : 210;
  setTimeout(() => {
    modal.classList.add('hidden');
    if (restoreFocus) restoreModalFocusOrigin();
  }, delay);
}

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
        const appVisible = !document.getElementById('app-screen').classList.contains('hidden');
        if (appVisible) {
          e.preventDefault();
          triggerFileUpload();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        const appVisible = !document.getElementById('app-screen').classList.contains('hidden');
        if (appVisible) {
          e.preventDefault();
          openShortcutsModal();
        }
        return;
      }

      if (e.key === 'Escape') {
        const activeDialog = getActiveOpenDialog();
        if (activeDialog) {
          e.preventDefault();
          if (activeDialog.id === 'settings-modal') closeSettings();
          else if (activeDialog.id === 'project-modal') closeProjectModal();
          else if (activeDialog.id === 'personal-modal') closePersonalModal();
          else if (activeDialog.id === 'diet-modal') closeDietModal();
          else if (activeDialog.id === 'tutorial-modal') closeTutorial();
          else if (activeDialog.id === 'visual-routine-modal') closeVisualRoutineModal();
          else if (activeDialog.id === 'pdf-consent-modal') closePdfShareConsentModal();
          else if (activeDialog.id === 'feedback-status-modal') closeFeedbackStatusModal();
          else if (activeDialog.id === 'backup-confirm-modal') closeBackupConfirmModal();
          else if (activeDialog.id === 'delete-account-modal') closeDeleteAccountModal();
          else if (activeDialog.id === 'shortcuts-modal') closeShortcutsModal();
          else if (activeDialog.id === 'nexus-history-modal') closeNexusHistoryModal();
          else if (activeDialog.id === 'doc-viewer-modal') closeDocViewerModal();
          else if (activeDialog.id === 'expense-modal') closeExpenseModal();
          else if (activeDialog.id === 'card-modal') closeCardModal();
          else if (activeDialog.id === 'edit-routine-modal') closeEditRoutineModal();
          else if (activeDialog.id === 'focus-timer-modal') closeFocusTimerModal();
          else if (activeDialog.id === 'command-palette-modal') closeCommandPalette();
          else if (activeDialog.id === 'privacy-policy-modal') closePrivacyPolicyModal();
          return;
        }
        closeLandingDropdown();
        closeGeminiSettingsPopover();
        closeAllComposerMenus();
        toggleHistoryColumn(false);
        return;
      }

      if (e.key === 'Tab') {
        const activeDialog = getActiveOpenDialog();
        if (!activeDialog) return;
        const focusables = Array.from(activeDialog.querySelectorAll(FOCUSABLE_SELECTOR)).filter(el => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    // =========================================================================
    // 6. TUTORIAL INTERATIVO
    // =========================================================================
    const TUTORIAL_STEPS = [
      {
        icon: '🤖',
        title: 'Bem-vindo ao Nexus v4.1',
        desc: 'O Nexus agora opera com Google Gemini Function Calling oficial, leitura real de documentos PDF/DOCX, migração segura de dados v3 e autenticação OAuth real.'
      },
      {
        icon: '🔐',
        title: 'Autorização Explícita (Governança)',
        desc: 'Sempre que a IA propuser adicionar, alterar ou concluir um hábito, você revisa um cartão claro e clica em "Autorizar ação" antes de qualquer gravação.'
      },
      {
        icon: '🧩',
        title: 'Modo Visual TEA/TDAH e "Dia Difícil"',
        desc: 'Use o botão "Passo a Passo" no topo para visualizar uma tarefa de cada vez com temporizador de foco, ou ative a rotina mínima nos dias mais difíceis.'
      },
      {
        icon: '📊',
        title: 'Painel Real (0%) e Relatórios PDF',
        desc: 'Seus gráficos começam em 0% e evoluem com base apenas nos seus hábitos concluídos. Exporte relatórios PDF limpos ou copie o resumo semanal em um clique.'
      }
    ];
    let currentTutorialStep = 0;

    function openTutorial(ev = null) {
      currentTutorialStep = 0;
      renderTutorialStep();
      openAnimatedModal('tutorial-modal', ev);
    }

    function goToTutorialStep(idx) {
      currentTutorialStep = idx;
      renderTutorialStep();
    }

    function renderTutorialStep() {
      const s = TUTORIAL_STEPS[currentTutorialStep];
      document.getElementById('tut-step-badge').textContent = `Passo ${currentTutorialStep + 1} de ${TUTORIAL_STEPS.length}`;
      document.getElementById('tut-icon').textContent = s.icon;
      document.getElementById('tut-title').textContent = s.title;
      document.getElementById('tut-desc').textContent = s.desc;
      document.getElementById('tut-prev-btn').disabled = currentTutorialStep === 0;
      document.getElementById('tut-next-btn').textContent = currentTutorialStep === TUTORIAL_STEPS.length - 1 ? 'Começar agora ✓' : 'Próximo →';
      for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
        const bar = document.querySelector(`#tut-dot-${i} span`);
        if (bar) bar.className = `w-full h-1.5 rounded-full block ${i <= currentTutorialStep ? 'bg-violet-600' : 'bg-zinc-300'}`;
      }
    }

    function nextTutorialStep() {
      if (currentTutorialStep < TUTORIAL_STEPS.length - 1) {
        currentTutorialStep++;
        renderTutorialStep();
      } else {
        closeTutorial();
      }
    }

    function prevTutorialStep() {
      if (currentTutorialStep > 0) {
        currentTutorialStep--;
        renderTutorialStep();
      }
    }

    function closeTutorial(markSeen = true) {
      closeAnimatedModal('tutorial-modal');
      if (markSeen) {
        const user = getCurrentUser();
        if (user) {
          user.tutorialSeen = true;
          saveCurrentUser(user);
        }
      }
    }

    // =========================================================================
    // 7. BANCO LOCAL, AUTENTICAÇÃO PBKDF2, BACKUP E EXCLUSÃO LGPD
    // =========================================================================
    function getUsersDB() {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY_USERS) || '{}');
      } catch {
        return {};
      }
    }

    function saveUsersDB(db) {
      localStorage.setItem(STORAGE_KEY_USERS, JSON.stringify(db));
    }

    function getActiveSessionEmail() {
      try {
        const raw = sessionStorage.getItem(STORAGE_KEY_SESSION) || localStorage.getItem(STORAGE_KEY_SESSION);
        if (!raw) return null;
        if (raw.startsWith('{')) {
          const parsed = JSON.parse(raw);
          if (!parsed.email || (parsed.expiresAt && Date.now() > parsed.expiresAt)) {
            clearActiveSession();
            return null;
          }
          return parsed.email;
        }
        return raw;
      } catch {
        return null;
      }
    }

    function setActiveSession(email) {
      const payload = JSON.stringify({
        email,
        issuedAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL_MS
      });
      sessionStorage.setItem(STORAGE_KEY_SESSION, payload);
      localStorage.setItem(STORAGE_KEY_SESSION, payload);
    }

    function clearActiveSession() {
      sessionStorage.removeItem(STORAGE_KEY_SESSION);
      localStorage.removeItem(STORAGE_KEY_SESSION);
    }

    function getCurrentUser() {
      const email = getActiveSessionEmail();
      if (!email) return null;
      const db = getUsersDB();
      const user = db[email];
      if (!user) return null;
      if (!user.logs) user.logs = {};
      if (!user.projects) user.projects = [];
      if (!user.conversations) user.conversations = [];
      if (!user.agentActionLogs) user.agentActionLogs = [];
      if (!user.routines) user.routines = [];
      if (!user.workoutLogs) user.workoutLogs = [];
      if (!user.measurementsHistory) user.measurementsHistory = [];
      user.routines.forEach(r => {
        if (!Array.isArray(r.daysOfWeek) || !r.daysOfWeek.length) {
          r.daysOfWeek = [0, 1, 2, 3, 4, 5, 6];
        }
        if (typeof r.endTime !== 'string') r.endTime = '';
      });
      return user;
    }

        let syncDebounceTimer = null;

    function saveCurrentUser(user) {
      const email = getActiveSessionEmail();
      if (!email) return;
      user.updatedAt = new Date().toISOString();
      const db = getUsersDB();
      db[email] = user;
      saveUsersDB(db);

      // Gancho automático para futura integração com back-end Node/Vercel
      if ((window.location.protocol === 'http:' || window.location.protocol === 'https:') && serverAuthenticatedUser) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = setTimeout(() => {
          fetch('/api/sync', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(user.csrfToken ? { 'X-CSRF-Token': user.csrfToken } : {})
            },
            body: JSON.stringify({
              routines: user.routines,
              logs: user.logs,
              inboxTasks: user.inboxTasks || [],
              dailyReviews: user.dailyReviews || {},
              deferredLogs: user.deferredLogs || [],
              updatedAt: user.updatedAt
            })
          }).catch(() => {});
        }, 1200);
      }
    }

    function getLoginAttempts() {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY_ATTEMPTS) || '{"count":0,"lockedUntil":0}');
      } catch {
        return { count: 0, lockedUntil: 0 };
      }
    }

    function saveLoginAttempts(data) {
      localStorage.setItem(STORAGE_KEY_ATTEMPTS, JSON.stringify(data));
    }

    function checkLockoutStatus() {
      const attempts = getLoginAttempts();
      const now = Date.now();
      const alertBox = document.getElementById('lockout-alert');
      const loginBtn = document.getElementById('login-submit-btn');

      if (attempts.lockedUntil && attempts.lockedUntil > now) {
        const remainingMs = attempts.lockedUntil - now;
        const hrs = Math.floor(remainingMs / 3600000);
        const mins = Math.ceil((remainingMs % 3600000) / 60000);
        if (alertBox) alertBox.classList.remove('hidden');
        const timerEl = document.getElementById('lockout-timer-text');
        if (timerEl) timerEl.textContent = `Você excedeu 5 tentativas incorretas. Tente novamente em ${hrs}h ${mins}min.`;
        if (loginBtn) {
          loginBtn.disabled = true;
          loginBtn.style.opacity = '0.5';
        }
        return true;
      } else {
        if (attempts.lockedUntil && attempts.lockedUntil <= now) {
          saveLoginAttempts({ count: 0, lockedUntil: 0 });
        }
        if (alertBox) alertBox.classList.add('hidden');
        if (loginBtn) {
          loginBtn.disabled = false;
          loginBtn.style.opacity = '1';
        }
        return false;
      }
    }

    function showAuthFeedback(msg, isError = true) {
      const el = document.getElementById('auth-feedback');
      if (!el) return;
      el.className = `mb-4 p-3 rounded-xl text-xs font-medium border ${
        isError ? 'bg-red-950/80 border-red-500 text-red-100' : 'bg-emerald-950/80 border-emerald-500 text-emerald-100'
      }`;
      el.textContent = msg;
      el.classList.remove('hidden');
    }

    function hideAuthFeedback() {
      document.getElementById('auth-feedback')?.classList.add('hidden');
    }

   function switchAuthTab(tab) {
      hideAuthFeedback();
      const isRegister = tab === 'register';
      const loginTab = document.getElementById('tab-auth-login');
      const regTab = document.getElementById('tab-auth-register');
      const nameGroup = document.getElementById('auth-name-group');
      const heading = document.getElementById('auth-heading');
      const subheading = document.getElementById('auth-subheading');
      const submitBtn = document.getElementById('auth-submit-btn');
      const forgotWrap = document.getElementById('auth-forgot-wrapper');

      if (loginTab && regTab) {
        loginTab.className = !isRegister
          ? 'py-2 rounded-full bg-[#10B981] text-[#0F1115] text-xs font-bold transition shadow-sm'
          : 'py-2 rounded-full text-[#94A3B8] hover:text-[#F8FAFC] text-xs font-semibold transition';
        regTab.className = isRegister
          ? 'py-2 rounded-full bg-[#10B981] text-[#0F1115] text-xs font-bold transition shadow-sm'
          : 'py-2 rounded-full text-[#94A3B8] hover:text-[#F8FAFC] text-xs font-semibold transition';
      }
      if (nameGroup) nameGroup.classList.toggle('hidden', !isRegister);
      if (heading) heading.textContent = isRegister ? 'Crie sua conta' : 'Bem-vindo de volta';
      if (subheading) subheading.textContent = isRegister ? 'Configure seu agente inteligente em segundos.' : 'Entre para continuar de onde parou.';
      if (submitBtn) submitBtn.textContent = isRegister ? 'Criar conta' : 'Entrar';
      if (forgotWrap) forgotWrap.classList.toggle('hidden', isRegister);
    }

        async function handleAuthSubmit(e) {
      e.preventDefault();
      const isRegister = !document.getElementById('auth-name-group')?.classList.contains('hidden');
      const email = document.getElementById('auth-email').value.trim().toLowerCase();
      const pwd = document.getElementById('auth-password').value;
      const name = (document.getElementById('auth-name')?.value.trim() || email.split('@')[0] || 'Usuário').slice(0, 80);

      if (pwd.length < 8) {
        showToast('A senha deve ter no mínimo 8 caracteres.', null, 'warning');
        return;
      }

      const isHttpOrigin = window.location.protocol === 'http:' || window.location.protocol === 'https:';
      if (isHttpOrigin) {
        try {
          const res = await fetch('/api/auth', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: isRegister ? 'register' : 'login',
              name,
              email,
              password: pwd
            })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            showToast(data.error || 'Não foi possível autenticar no servidor.', null, 'error');
            return;
          }

          serverAuthenticatedUser = data.user;
          const db = getUsersDB();
          if (!db[email]) {
            db[email] = {
              id: data.user.id,
              name: data.user.name || name,
              email,
              csrfToken: data.csrfToken || null,
              createdAt: data.user.created_at || new Date().toISOString(),
              lgpdConsentAt: new Date().toISOString(),
              tutorialSeen: false,
              routines: [],
              logs: {},
              projects: [],
              conversations: [],
              agentActionLogs: [],
              workoutPlan: null,
              workoutLogs: [],
              measurementsHistory: [],
              dietData: null
            };
          } else {
            db[email].id = data.user.id;
            db[email].name = data.user.name || db[email].name;
            db[email].csrfToken = data.csrfToken || db[email].csrfToken;
          }
          saveUsersDB(db);
          recordLastAuthMethod('email');
          setActiveSession(email);
          enterApp();
          return;
        } catch (_) {
          // Fallback local apenas se o servidor estiver inacessível
        }
      }

      const db = getUsersDB();
      if (isRegister) {
        if (db[email]) {
          showToast('Já existe uma conta com este e-mail. Use a aba "Entrar".', null, 'warning');
          return;
        }
        const passwordSalt = generateRandomSaltHex(16);
        const passwordHash = await derivePbkdf2Hex(pwd, passwordSalt, PBKDF2_ITERATIONS);
        db[email] = {
          name,
          email,
          passwordSalt,
          pbkdf2Iterations: PBKDF2_ITERATIONS,
          passwordHash,
          createdAt: new Date().toISOString(),
          lgpdConsentAt: new Date().toISOString(),
          tutorialSeen: false,
          routines: [],
          logs: {},
          projects: [],
          conversations: [],
          agentActionLogs: [],
          workoutPlan: null,
          workoutLogs: [],
          measurementsHistory: [],
          dietData: null
        };
        saveUsersDB(db);
        recordLastAuthMethod('email');
        setActiveSession(email);
        enterApp();
        return;
      }

      const user = db[email];
      const isValid = user ? await verifyUserPassword(user, pwd) : false;
      if (!isValid) {
        showToast('E-mail ou senha incorretos.', null, 'error');
        return;
      }
      recordLastAuthMethod('email');
      setActiveSession(email);
      enterApp();
    }

    function checkPasswordStrength(pwd) {
      const rLen = pwd.length >= 8;
      const rUpper = /[A-Z]/.test(pwd) && /[a-z]/.test(pwd);
      const rNum = /\d/.test(pwd);
      const rSym = /[^A-Za-z0-9]/.test(pwd);
      const mark = (id, ok, txt) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = (ok ? '✓ ' : '○ ') + txt;
        el.className = ok ? 'text-emerald-300 font-semibold' : 'text-zinc-400';
      };
      mark('rule-len', rLen, 'Mínimo de 8 caracteres');
      mark('rule-upper', rUpper, 'Pelo menos 1 letra maiúscula e 1 minúscula');
      mark('rule-num', rNum, 'Pelo menos 1 número');
      mark('rule-sym', rSym, 'Pelo menos 1 caractere especial (!@#$%&*)');
      return rLen && rUpper && rNum && rSym;
    }

    async function handleRegister(e) {
      e.preventDefault();
      hideAuthFeedback();
      if (checkLockoutStatus()) return;

      const name = document.getElementById('reg-name').value.trim().slice(0, 80);
      const email = document.getElementById('reg-email').value.trim().toLowerCase();
      const pwd = document.getElementById('reg-password').value;
      const lgpd = document.getElementById('reg-lgpd').checked;

      if (!lgpd) {
        showAuthFeedback('É necessário aceitar a Política de Privacidade e os termos da LGPD.');
        return;
      }
      if (!checkPasswordStrength(pwd)) {
        showAuthFeedback('A senha precisa atender a todos os critérios de segurança exibidos abaixo.');
        return;
      }

      const db = getUsersDB();
      if (db[email]) {
        showAuthFeedback('Já existe uma conta cadastrada com este e-mail. Use a aba "Entrar".');
        return;
      }

      const regBtn = document.getElementById('reg-submit-btn');
      if (regBtn) { regBtn.disabled = true; regBtn.textContent = 'Criptografando senha...'; }

      const passwordSalt = generateRandomSaltHex(16);
      const passwordHash = await derivePbkdf2Hex(pwd, passwordSalt, PBKDF2_ITERATIONS);

      db[email] = {
        name,
        email,
        passwordSalt,
        pbkdf2Iterations: PBKDF2_ITERATIONS,
        passwordHash,
        createdAt: new Date().toISOString(),
        lgpdConsentAt: new Date().toISOString(),
        tutorialSeen: false,
        routines: [],
        logs: {},
        projects: [],
        conversations: [],
        agentActionLogs: [],
        workoutPlan: null,
        workoutLogs: [],
        measurementsHistory: [],
        dietData: null
      };

      saveUsersDB(db);
      recordLastAuthMethod('email');
      setActiveSession(email);
      if (regBtn) { regBtn.disabled = false; regBtn.textContent = 'Criar conta e continuar'; }
      enterApp();
    }

    async function handleLogin(e) {
      e.preventDefault();
      hideAuthFeedback();
      if (checkLockoutStatus()) return;

      const email = document.getElementById('login-email').value.trim().toLowerCase();
      const pwd = document.getElementById('login-password').value;
      const db = getUsersDB();
      const user = db[email];

      const loginBtn = document.getElementById('login-submit-btn');
      if (loginBtn) { loginBtn.disabled = true; loginBtn.textContent = 'Verificando...'; }

      let isValid = false;
      if (user) {
        isValid = await verifyUserPassword(user, pwd);
      }

      if (loginBtn) { loginBtn.disabled = false; loginBtn.textContent = 'Continuar'; }

      if (!isValid) {
        const attempts = getLoginAttempts();
        attempts.count += 1;
        if (attempts.count >= 5) {
          attempts.lockedUntil = Date.now() + 24 * 60 * 60 * 1000;
          saveLoginAttempts(attempts);
          checkLockoutStatus();
          showAuthFeedback('Limite de 5 tentativas excedido. Acesso bloqueado por 24 horas.');
        } else {
          saveLoginAttempts(attempts);
          showAuthFeedback(`Credenciais inválidas. Tentativa ${attempts.count} de 5.`);
        }
        return;
      }

      saveLoginAttempts({ count: 0, lockedUntil: 0 });
      recordLastAuthMethod('email');
      setActiveSession(email);
      enterApp();
    }

    function renderSavedAccountsHint() {
      const db = getUsersDB();
      const emails = Object.keys(db).filter(k => !k.startsWith('oauth_'));
      const box = document.getElementById('saved-accounts-hint');
      if (!box) return;
      if (emails.length) {
        box.innerHTML = `<p class="text-[11px] opacity-80">Contas locais salvas neste dispositivo:</p><div class="flex flex-wrap justify-center gap-1.5 mt-1.5">${emails.map(em => `<button type="button" onclick="openEmailAuthStep('login'); document.getElementById('login-email').value='${escapeHtml(em)}'" class="text-[11px] px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-violet-200">${escapeHtml(em)}</button>`).join('')}</div>`;
      } else {
        box.innerHTML = '';
      }
    }

      async function handleLogout() {
      if (window.location.protocol.startsWith('http')) {
        try {
          await fetch(OAUTH_ENDPOINTS.logout, { method: 'POST', credentials: 'include' });
        } catch (_) {}
      }
      serverAuthenticatedUser = null;
      stopVoiceLiveSession();
      stopActiveChatGeneration();
      clearActiveSession();
      financeData = { monthlyBudget: 2000, card: null, transactions: [] };
      closeSettings();
      if (reminderMonitorInterval) {
        clearInterval(reminderMonitorInterval);
        reminderMonitorInterval = null;
      }
      goToLanding();
      showToast('Sessão encerrada com segurança.', null, 'info');
    }

    function exportUserBackupJSON() {
      const user = getCurrentUser();
      if (!user) return;
      const safeUser = { ...user };
      delete safeUser.passwordHash;
      delete safeUser.passwordSalt;
      delete safeUser.pbkdf2Iterations;
      delete safeUser.csrfToken;

      const payload = {
        app: 'Nexus Rotina e Produtividade',
        version: '4.1',
        exportedAt: new Date().toISOString(),
        user: safeUser
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexus-backup-${getLocalDateISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Backup JSON exportado (sem hash/salt de senha).', null, 'success');
    }

    function sanitizeImportedUser(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
      if (!email || !email.includes('@') || email.length > 120) return null;
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : 'Usuário';
      const routines = Array.isArray(raw.routines)
        ? raw.routines.slice(0, 120).filter(r => r && typeof r.title === 'string').map(r => ({
            id: String(r.id || 'rot_' + Math.random().toString(36).slice(2, 8)).slice(0, 60),
            title: String(r.title).trim().slice(0, 120),
            time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.time || '')) ? String(r.time) : '08:00',
            endTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(r.endTime || '')) ? String(r.endTime) : '',
            daysOfWeek: Array.isArray(r.daysOfWeek) ? r.daysOfWeek.filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [0, 1, 2, 3, 4, 5, 6]
          }))
        : [];
      return {
        name,
        email,
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
        lgpdConsentAt: typeof raw.lgpdConsentAt === 'string' ? raw.lgpdConsentAt : new Date().toISOString(),
        tutorialSeen: Boolean(raw.tutorialSeen),
        routines,
        logs: raw.logs && typeof raw.logs === 'object' && !Array.isArray(raw.logs) ? raw.logs : {},
        projects: Array.isArray(raw.projects) ? raw.projects.slice(0, 60) : [],
        conversations: Array.isArray(raw.conversations) ? raw.conversations.slice(0, 100) : [],
        agentActionLogs: Array.isArray(raw.agentActionLogs) ? raw.agentActionLogs.slice(0, 200) : [],
        workoutPlan: raw.workoutPlan && typeof raw.workoutPlan === 'object' ? raw.workoutPlan : null,
        workoutLogs: Array.isArray(raw.workoutLogs) ? raw.workoutLogs.slice(0, 365) : [],
        measurementsHistory: Array.isArray(raw.measurementsHistory) ? raw.measurementsHistory.slice(0, 120) : [],
        dietData: raw.dietData && typeof raw.dietData === 'object' ? raw.dietData : null
      };
    }

    function prepareImportBackupFile(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        showToast('Arquivo de backup excede 5 MB.', null, 'error');
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}'));
          const safeUser = sanitizeImportedUser(parsed?.user);
          if (!safeUser) {
            showToast('Arquivo de backup inválido ou corrompido.', null, 'error');
            return;
          }
          const db = getUsersDB();
          const exists = Boolean(db[safeUser.email]);
          pendingBackupPayload = { safeUser, exists };

          document.getElementById('bkp-modal-desc').textContent = exists
            ? `Já existe uma conta local para "${safeUser.email}". Deseja sobrescrever os dados existentes (${safeUser.routines.length} hábitos e ${safeUser.conversations.length} conversas)?`
            : `Restaurar conta "${safeUser.email}" com ${safeUser.routines.length} hábitos e ${safeUser.conversations.length} conversas neste navegador?`;

          document.getElementById('bkp-password-box').classList.toggle('hidden', !exists);
          document.getElementById('bkp-new-password-box').classList.toggle('hidden', exists);
          document.getElementById('bkp-verify-password').value = '';
          document.getElementById('bkp-new-password').value = '';
          document.getElementById('bkp-new-password-confirm').value = '';
          openAnimatedModal('backup-confirm-modal');
        } catch {
          showToast('Não foi possível ler o JSON do backup.', null, 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    }

    function closeBackupConfirmModal() {
      pendingBackupPayload = null;
      closeAnimatedModal('backup-confirm-modal');
    }

    async function confirmAndApplyBackup() {
      if (!pendingBackupPayload) return;
      const { safeUser, exists } = pendingBackupPayload;
      const db = getUsersDB();

      if (exists) {
        const existingUser = db[safeUser.email];
        if (existingUser.passwordHash) {
          const pwd = document.getElementById('bkp-verify-password').value;
          const ok = await verifyUserPassword(existingUser, pwd);
          if (!ok) {
            showToast('Senha incorreta. Restauração cancelada.', null, 'error');
            return;
          }
          safeUser.passwordSalt = existingUser.passwordSalt || null;
          safeUser.pbkdf2Iterations = existingUser.pbkdf2Iterations || null;
          safeUser.passwordHash = existingUser.passwordHash;
        }
      } else {
        const newPwd = document.getElementById('bkp-new-password').value;
        const confirmPwd = document.getElementById('bkp-new-password-confirm').value;
        if (!checkPasswordStrength(newPwd)) {
          showToast('Crie uma senha forte (mín. 8 caracteres, maiúscula, número e símbolo).', null, 'warning');
          return;
        }
        if (newPwd !== confirmPwd) {
          showToast('As senhas digitadas não coincidem.', null, 'warning');
          return;
        }
        const salt = generateRandomSaltHex(16);
        safeUser.passwordSalt = salt;
        safeUser.pbkdf2Iterations = PBKDF2_ITERATIONS;
        safeUser.passwordHash = await derivePbkdf2Hex(newPwd, salt, PBKDF2_ITERATIONS);
      }

      db[safeUser.email] = safeUser;
      saveUsersDB(db);
      setActiveSession(safeUser.email);
      closeBackupConfirmModal();
      enterApp();
      showToast('Backup validado e restaurado com segurança!', null, 'success');
    }

    function openDeleteAccountModal(ev = null) {
      document.getElementById('del-acc-password').value = '';
      openAnimatedModal('delete-account-modal', ev);
    }

    function closeDeleteAccountModal() {
      closeAnimatedModal('delete-account-modal');
    }

    async function confirmDeleteCurrentAccount(e) {
      e.preventDefault();
      const user = getCurrentUser();
      const email = getActiveSessionEmail();
      if (!user || !email) return;

      const pwdInput = document.getElementById('del-acc-password').value;
      if (user.passwordHash) {
        const ok = await verifyUserPassword(user, pwdInput);
        if (!ok) {
          showToast('Senha incorreta. Exclusão cancelada.', null, 'error');
          return;
        }
      } else if (pwdInput.trim().toUpperCase() !== 'EXCLUIR') {
        showToast('Digite EXCLUIR para confirmar a exclusão.', null, 'warning');
        return;
      }

      const db = getUsersDB();
      delete db[email];
      saveUsersDB(db);
      closeDeleteAccountModal();
      await handleLogout();
      showToast('Conta e dados locais excluídos permanentemente (LGPD Art. 18).', null, 'success');
    }

    // =========================================================================
    // 8. NAVEGAÇÃO, CHECKLIST, MODO "DIA DIFÍCIL" E ROTINA VISUAL TEA/TDAH
    // =========================================================================
    function enterApp() {
      stopShowcaseAutoplay();
      const user = getCurrentUser();
      if (!user) {
        goToLanding();
        return;
      }
      financeData = loadFinanceData();
            
      document.querySelectorAll('[role="dialog"], #nexus-voice-overlay, #gemini-settings-popover').forEach(el => {
        el.classList.add('hidden');
        el.classList.remove('is-entering');
      });
      
       isSidebarCollapsed = false;
      const sb = document.getElementById('main-sidebar');
      if (sb) {
        sb.classList.remove('w-16', 'is-collapsed');
        sb.classList.add('w-60');
        sb.querySelectorAll('.sidebar-label').forEach(el => el.classList.remove('hidden'));
      }

      document.getElementById('landing-screen').classList.add('hidden');
      document.getElementById('auth-screen').classList.add('hidden');
      document.getElementById('app-screen').classList.remove('hidden');

      const initial = (user.name || 'U').charAt(0).toUpperCase();
      document.getElementById('sidebar-avatar-initial').textContent = initial;
      const mobileAvatar = document.getElementById('mobile-header-avatar');
      if (mobileAvatar) mobileAvatar.textContent = initial;
      document.getElementById('sidebar-user-name').textContent = user.name;
      document.getElementById('sidebar-user-email').textContent = user.email;
      document.getElementById('hero-user-name').textContent = user.name.split(' ')[0];
      document.getElementById('active-date-picker').value = activeDateStr;

      if (user.conversations.length > 0 && !activeConversationId) {
        activeConversationId = user.conversations[0].id;
      }

      updateEngineStatusIndicator();
      renderConversationList();
      renderActiveConversation();
      renderDailyChecklist();
      renderProjectsView();
      renderRoutineManager();
      renderSpecialistPlans();
      refreshAnalyticsViews();
      checkHardDaySuggestion();
      renderFinanceUI();
      switchMainView('chat');

      if (!user.tutorialSeen) {
        setTimeout(() => openTutorial(), 450);
      }
    }

       function toggleMainSidebar() {
      const sb = document.getElementById('main-sidebar');
      if (!sb) return;
      isSidebarCollapsed = !isSidebarCollapsed;
      if (isSidebarCollapsed) {
        sb.classList.remove('w-60');
        sb.classList.add('w-16', 'is-collapsed');
        sb.querySelectorAll('.sidebar-label').forEach(el => el.classList.add('hidden'));
      } else {
        sb.classList.remove('w-16', 'is-collapsed');
        sb.classList.add('w-60');
        sb.querySelectorAll('.sidebar-label').forEach(el => el.classList.remove('hidden'));
      }
    }

    function toggleHistoryColumn(forceState = null) {
      const col = document.getElementById('chat-history-column');
      const btn = document.getElementById('reopen-history-btn');
      const willOpen = forceState !== null ? forceState : !col.classList.contains('is-open');
      col.classList.toggle('is-open', willOpen);
      if (btn) btn.setAttribute('aria-expanded', String(willOpen));
    }

    function toggleChecklistDrawer(forceState = null) {
      const drawer = document.getElementById('quick-daily-checklist-bar');
      const btn = document.getElementById('toggle-checklist-btn');
      const willOpen = forceState !== null ? forceState : drawer.classList.contains('hidden');
      drawer.classList.toggle('hidden', !willOpen);
      if (btn) btn.setAttribute('aria-expanded', String(willOpen));
    }

        function switchMainView(viewName, originEvent = null) {
      const mainArea = document.getElementById('app-main-area');
      ['chat', 'projetos', 'rotina', 'faturas', 'painel', 'relatorios'].forEach(v => {
        const el = document.getElementById(`view-${v}`);
        if (!el) return;
        if (mainArea && el.parentElement !== mainArea) {
          mainArea.appendChild(el);
        }
        el.classList.toggle('hidden', v !== viewName);
      });

        const targetView = document.getElementById(`view-${viewName}`);
      if (targetView) {
        let p = targetView.parentElement;
        while (p && p.id !== 'app-screen') {
          p.classList.remove('hidden');
          p = p.parentElement;
        }
      }

      const activeBtn = originEvent?.currentTarget;
      document.querySelectorAll('.nav-main-btn').forEach(btn => {
        if (btn.dataset.view === viewName) {
          btn.classList.add('active');
          btn.setAttribute('aria-current', 'page');
          btn.style.backgroundColor = 'var(--accent-soft)';
          btn.style.color = 'var(--accent)';
        } else {
          btn.classList.remove('active');
          btn.removeAttribute('aria-current');
          btn.style.backgroundColor = 'transparent';
          btn.style.color = 'var(--text-secondary)';
        }
      });

      const topLabel = document.getElementById('topbar-view-title');
      if (topLabel) {
        const titles = {
          chat: '',
          projetos: 'Projetos',
          rotina: 'Agenda de Rotina',
          faturas: 'Faturas do Cartão',
          painel: 'Painel de Produtividade',
          relatorios: 'Relatórios Analíticos'
        };
        topLabel.textContent = titles[viewName] || '';
        if (activeBtn && !prefs.calmMode && titles[viewName]) {
          animateSharedElementFlip(activeBtn, topLabel);
        }
      }

      if (viewName === 'faturas') renderFinanceUI();
      if (viewName === 'painel' || viewName === 'relatorios') {
        refreshAnalyticsViews();
      }
      if (viewName === 'rotina') {
        renderRoutineManager();
        renderSpecialistPlans();
      }
      if (viewName === 'projetos') {
        renderProjectsView();
      }
    }

    function handleDateChange(newDateStr) {
      if (!newDateStr) return;
      activeDateStr = newDateStr;
      renderDailyChecklist();
      refreshAnalyticsViews();
      checkHardDaySuggestion();
    }

    function getScheduledRoutinesForDate(user, isoStr) {
      const wd = getWeekdayIndex(isoStr);
      const list = user.routines.filter(r => {
        const days = Array.isArray(r.daysOfWeek) && r.daysOfWeek.length ? r.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
        return days.includes(wd);
      });
      if (isHardDayModeActive && isoStr === getLocalDateISO() && list.length > 2) {
        return list.slice(0, 2);
      }
      return list;
    }

    function getCompletionStatsForDate(user, isoStr) {
      const scheduled = getScheduledRoutinesForDate(user, isoStr);
      if (!scheduled.length) return { done: 0, total: 0, pct: 0, scheduled };
      const log = user.logs[isoStr] || {};
      const done = scheduled.filter(r => log[r.id]).length;
      return { done, total: scheduled.length, pct: Math.round((done / scheduled.length) * 100), scheduled };
    }

    function checkHardDaySuggestion() {
      const banner = document.getElementById('hard-day-banner');
      if (!banner) return;
      const user = getCurrentUser();
      const todayIso = getLocalDateISO();
      if (!user || user.routines.length < 3 || hardDayDismissedForDate === todayIso) {
        banner.classList.add('hidden');
        return;
      }

      const logKeys = Object.keys(user.logs).sort().slice(-3);
      let lowDays = 0;
      logKeys.forEach(d => {
        const st = getCompletionStatsForDate(user, d);
        if (st.total > 0 && st.pct <= 40) lowDays++;
      });

      const show = (lowDays >= 2) || isHardDayModeActive;
      banner.classList.toggle('hidden', !show);
      const btn = document.getElementById('toggle-hard-day-btn');
      if (btn) {
        btn.textContent = isHardDayModeActive
          ? 'Voltar para rotina completa'
          : 'Ativar rotina mínima (2 tarefas)';
      }
    }

    function toggleHardDayMode() {
      isHardDayModeActive = !isHardDayModeActive;
      checkHardDaySuggestion();
      renderDailyChecklist();
      showToast(isHardDayModeActive
        ? 'Modo "Dia Difícil" ativado: foque apenas nas 2 prioridades de hoje.'
        : 'Rotina completa restaurada.', null, 'info');
    }

    function dismissHardDayBanner() {
      hardDayDismissedForDate = getLocalDateISO();
      document.getElementById('hard-day-banner')?.classList.add('hidden');
    }

    function renderDailyChecklist() {
      const user = getCurrentUser();
      if (!user) return;

      document.getElementById('checklist-date-label').textContent = formatDisplayDate(activeDateStr);
      document.getElementById('checklist-weekday-label').textContent = getWeekdayName(activeDateStr);
      const container = document.getElementById('quick-checklist-items');
      const badge = document.getElementById('checklist-progress-badge');
      const dot = document.getElementById('checklist-status-dot');

      const { pct, scheduled } = getCompletionStatsForDate(user, activeDateStr);
      badge.textContent = `${pct}%`;
      if (dot) {
        dot.className = `w-2 h-2 rounded-full transition-colors ${pct === 100 && scheduled.length ? 'bg-emerald-500' : pct > 0 ? 'bg-amber-500' : 'bg-violet-600'}`;
      }

      if (!scheduled.length) {
        container.innerHTML = `<span class="text-xs italic" style="color: var(--text-secondary);">Nenhum hábito programado para ${getWeekdayName(activeDateStr)}. Adicione em Agenda de Rotina.</span>`;
        return;
      }

      const dayLog = user.logs[activeDateStr] || {};
      container.innerHTML = scheduled.map(r => {
        const checked = !!dayLog[r.id];
        return `
          <button type="button" onclick="toggleRoutineCheck('${r.id}')" aria-pressed="${checked}" class="min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-2 transition ${
            checked ? 'bg-emerald-700 text-white border-emerald-700' : 'hover:border-violet-500'
          }" style="${checked ? '' : 'background-color: var(--bg-input); border-color: var(--border-color);'}">
            <span>${checked ? '✓' : '○'}</span>
            <span>${escapeHtml(r.title)}</span>
            <span class="opacity-70">(${escapeHtml(r.time)})</span>
          </button>
        `;
      }).join('');
    }

    function toggleRoutineCheck(routineId) {
      const user = getCurrentUser();
      if (!user) return;
      if (!user.logs[activeDateStr]) user.logs[activeDateStr] = {};
      user.logs[activeDateStr][routineId] = !user.logs[activeDateStr][routineId];
      saveCurrentUser(user);
      renderDailyChecklist();
      refreshAnalyticsViews();
      checkHardDaySuggestion();
      pulseChangeAwareness('toggle-checklist-btn');
    }

    // ROTINA VISUAL PASSO A PASSO PARA TEA / TDAH
    let visualStepIndex = 0;
    let visualTimerInterval = null;
    let visualTimerSecondsLeft = 900;

    function guessPictogramForTask(title) {
      const t = normalizeText(title);
      if (t.includes('agua') || t.includes('hidrat')) return '💧';
      if (t.includes('estud') || t.includes('ler') || t.includes('livr') || t.includes('java') || t.includes('codigo')) return '📚';
      if (t.includes('academ') || t.includes('trein') || t.includes('corr') || t.includes('caminh')) return '🏋️';
      if (t.includes('dorm') || t.includes('sono') || t.includes('descans')) return '🌙';
      if (t.includes('com') || t.includes('almoc') || t.includes('jantar') || t.includes('cafe')) return '🍽️';
      if (t.includes('trabalh') || t.includes('reuni')) return '💻';
      return '⭐';
    }

    function toggleVisualRoutineModal(ev = null) {
      visualStepIndex = 0;
      resetVisualTimer(15);
      renderVisualRoutineStage();
      openAnimatedModal('visual-routine-modal', ev);
    }

    function closeVisualRoutineModal() {
      stopVisualTimer();
      closeAnimatedModal('visual-routine-modal');
    }

    function renderVisualRoutineStage() {
      const user = getCurrentUser();
      const stage = document.getElementById('visual-routine-stage');
      if (!user || !stage) return;

      const { scheduled } = getCompletionStatsForDate(user, activeDateStr);
      if (!scheduled.length) {
        stage.innerHTML = `<p class="text-sm py-8" style="color: var(--text-secondary);">Você ainda não tem atividades agendadas para hoje. Adicione hábitos na aba <strong>Agenda de Rotina</strong>.</p>`;
        return;
      }

      if (visualStepIndex >= scheduled.length) visualStepIndex = 0;
      const item = scheduled[visualStepIndex];
      const dayLog = user.logs[activeDateStr] || {};
      const done = !!dayLog[item.id];
      const mm = String(Math.floor(visualTimerSecondsLeft / 60)).padStart(2, '0');
      const ss = String(visualTimerSecondsLeft % 60).padStart(2, '0');

      stage.innerHTML = `
        <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold" style="background-color: var(--accent-soft); color: var(--accent);">
          Passo ${visualStepIndex + 1} de ${scheduled.length}
        </div>
        <div class="p-6 rounded-3xl border space-y-3" style="background-color: var(--bg-input); border-color: var(--border-color);">
          <div class="text-6xl leading-none" aria-hidden="true">${guessPictogramForTask(item.title)}</div>
          <h4 class="text-2xl font-bold">${escapeHtml(item.title)}</h4>
          <p class="text-sm opacity-80">Horário previsto: <strong>${escapeHtml(item.time)}</strong></p>
          <p id="vr-timer-display" class="font-mono text-4xl font-extrabold text-violet-600 pt-2">${mm}:${ss}</p>
          <div class="flex flex-wrap justify-center gap-2 pt-1">
            <button type="button" onclick="resetVisualTimer(5)" class="min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold" style="border-color: var(--border-color);">5 min</button>
            <button type="button" onclick="resetVisualTimer(15)" class="min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold" style="border-color: var(--border-color);">15 min</button>
            <button type="button" onclick="resetVisualTimer(25)" class="min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold" style="border-color: var(--border-color);">25 min</button>
            <button type="button" id="vr-start-btn" onclick="toggleVisualTimerRun()" class="min-h-[36px] px-4 py-1.5 rounded-xl bg-violet-700 text-white text-xs font-bold">${visualTimerInterval ? 'Pausar' : 'Iniciar Foco'}</button>
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button type="button" onclick="stepVisualRoutine(-1)" class="min-h-[40px] px-4 py-2 rounded-xl border text-xs font-semibold" style="border-color: var(--border-color);">← Anterior</button>
          <button type="button" onclick="completeCurrentVisualStep('${item.id}')" class="primary-action-btn flex-1 min-h-[40px] px-4 py-2 rounded-xl ${done ? 'bg-emerald-700' : 'bg-violet-700'} text-white text-xs font-bold">
            ${done ? '✓ Concluído! Ir para o próximo' : 'Marcar como Concluído ✓'}
          </button>
          <button type="button" onclick="stepVisualRoutine(1)" class="min-h-[40px] px-4 py-2 rounded-xl border text-xs font-semibold" style="border-color: var(--border-color);">Próximo →</button>
        </div>
      `;
    }

    function stepVisualRoutine(delta) {
      const user = getCurrentUser();
      if (!user) return;
      const { scheduled } = getCompletionStatsForDate(user, activeDateStr);
      if (!scheduled.length) return;
      visualStepIndex = (visualStepIndex + delta + scheduled.length) % scheduled.length;
      renderVisualRoutineStage();
    }

    function completeCurrentVisualStep(routineId) {
      const user = getCurrentUser();
      if (!user) return;
      if (!user.logs[activeDateStr]) user.logs[activeDateStr] = {};
      user.logs[activeDateStr][routineId] = true;
      saveCurrentUser(user);
      renderDailyChecklist();
      refreshAnalyticsViews();
      stopVisualTimer();
      stepVisualRoutine(1);
      showToast('Passo concluído! Muito bem!', null, 'success');
    }

    function resetVisualTimer(minutes) {
      stopVisualTimer();
      visualTimerSecondsLeft = minutes * 60;
      const el = document.getElementById('vr-timer-display');
      if (el) {
        const mm = String(Math.floor(visualTimerSecondsLeft / 60)).padStart(2, '0');
        el.textContent = `${mm}:00`;
      }
    }

    function stopVisualTimer() {
      if (visualTimerInterval) {
        clearInterval(visualTimerInterval);
        visualTimerInterval = null;
      }
    }

    function toggleVisualTimerRun() {
      if (visualTimerInterval) {
        stopVisualTimer();
        renderVisualRoutineStage();
        return;
      }
      visualTimerInterval = setInterval(() => {
        if (visualTimerSecondsLeft > 0) {
          visualTimerSecondsLeft--;
          const mm = String(Math.floor(visualTimerSecondsLeft / 60)).padStart(2, '0');
          const ss = String(visualTimerSecondsLeft % 60).padStart(2, '0');
          const el = document.getElementById('vr-timer-display');
          if (el) el.textContent = `${mm}:${ss}`;
        } else {
          stopVisualTimer();
          showToast('Tempo de foco concluído! Faça uma pequena pausa.', null, 'success');
          speakIfEnabled('Tempo de foco concluído.');
          renderVisualRoutineStage();
        }
      }, 1000);
      renderVisualRoutineStage();
    }

    // =========================================================================
    // 9. COMPOSITOR, MENU "+", ANEXOS REAIS (PDF.js / Mammoth.js) E PROJETOS
    // =========================================================================
    function syncComposerPlacement(hasMessages) {
      const form = document.getElementById('nexus-composer-form');
      const homeSlot = document.getElementById('composer-home-slot');
      const bottomSlot = document.getElementById('composer-bottom-slot');
      if (!form || !homeSlot || !bottomSlot) return;
      const target = hasMessages ? bottomSlot : homeSlot;
      if (form.parentElement !== target) {
        target.appendChild(form);
      }
    }

    function toggleComposerPlusMenu(e) {
      e.stopPropagation();
      const menu = document.getElementById('composer-plus-menu');
      const btn = document.getElementById('composer-plus-btn');
      const willOpen = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !willOpen);
      btn.setAttribute('aria-expanded', String(willOpen));
      if (!willOpen) {
        document.getElementById('composer-project-submenu').classList.add('hidden');
      } else {
        renderComposerProjectSubmenu();
      }
    }

    function toggleProjectSubmenu(e) {
      e.stopPropagation();
      const sub = document.getElementById('composer-project-submenu');
      sub.classList.toggle('hidden');
      renderComposerProjectSubmenu();
    }

    function closeAllComposerMenus() {
      document.getElementById('composer-plus-menu')?.classList.add('hidden');
      document.getElementById('composer-project-submenu')?.classList.add('hidden');
      document.getElementById('composer-plus-btn')?.setAttribute('aria-expanded', 'false');
    }

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#composer-plus-menu') && !e.target.closest('#composer-plus-btn')) {
        closeAllComposerMenus();
      }
      if (!e.target.closest('#gemini-settings-popover') && !e.target.closest('#gemini-gear-btn')) {
        closeGeminiSettingsPopover();
      }
      if (!e.target.closest('#landing-dropdown-wrapper')) {
        closeLandingDropdown();
      }
    });

    function renderComposerProjectSubmenu() {
      const user = getCurrentUser();
      const list = document.getElementById('composer-project-list');
      if (!user || !list) return;
      if (!user.projects.length) {
        list.innerHTML = `<p class="px-2 py-1 text-xs opacity-70">Nenhum projeto criado ainda.</p>`;
        return;
      }
      list.innerHTML = user.projects.map(p => `
        <button type="button" onclick="attachProjectToChat('${p.id}')" class="w-full min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs text-left hover:opacity-80 flex items-center justify-between gap-2">
          <span class="truncate">${escapeHtml(p.name)}</span>
          ${activeProjectId === p.id ? '<span class="text-emerald-600 font-bold">✓</span>' : ''}
        </button>
      `).join('');
    }

    function triggerFileUpload() {
      closeAllComposerMenus();
      document.getElementById('hidden-chat-file-input').click();
    }

         async function extractRealFileContent(file) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const isTextExt = ['txt', 'md', 'csv', 'json', 'js', 'ts', 'py', 'html', 'css', 'xml', 'sql', 'java', 'c', 'cpp'].includes(ext);

      const normalizeExtracted = (raw) => String(raw || '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      if (ext === 'pdf' && window.pdfjsLib) {
        const buffer = await file.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
        const maxPages = Math.min(pdf.numPages, 200);
        const chunks = [];
        for (let i = 1; i <= maxPages; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          const pageStr = content.items.map(it => it.str).join(' ');
          chunks.push(`--- Página ${i} ---\n${pageStr}`);
        }
        const suffix = pdf.numPages > maxPages ? `\n\n[Nota: exibindo as primeiras ${maxPages} de ${pdf.numPages} páginas]` : '';
        return {
          text: normalizeExtracted(chunks.join('\n\n') + suffix),
          mode: `PDF (${maxPages}/${pdf.numPages} págs)`
        };
      }

      if (ext === 'docx' && window.mammoth) {
        const buffer = await file.arrayBuffer();
        const result = await window.mammoth.extractRawText({ arrayBuffer: buffer });
        return { text: normalizeExtracted(result.value), mode: 'DOCX (Word)' };
      }

      if (isTextExt || file.type.startsWith('text/')) {
        const txt = await file.text();
        return { text: normalizeExtracted(txt), mode: `Texto (${ext.toUpperCase() || 'TXT'})` };
      }

      return {
        text: '',
        mode: `Arquivo binário (${ext.toUpperCase() || file.type || 'desconhecido'})`
      };
    }

    async function handleChatFileSelected(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      const sizeKB = Math.max(1, Math.round(file.size / 1024));
      showToast(`Extraindo texto completo de "${file.name}"...`, null, 'info');

      try {
        const { text, mode } = await extractRealFileContent(file);
        const cappedText = text.slice(0, 300000);
        pendingAttachment = {
          name: file.name,
          sizeKB,
          type: mode,
          isScreenshot: false,
          extractedText: cappedText
        };
        if (cappedText) {
          lastAnalyzedDoc = {
            conversationId: activeConversationId,
            name: file.name,
            type: mode,
            text: cappedText
          };
        }
        renderAttachmentPreview();
        showToast(
          cappedText ? `${cappedText.length.toLocaleString('pt-BR')} caracteres extraídos de "${file.name}"!` : `Anexo "${file.name}" pronto.`,
          null,
          cappedText ? 'success' : 'warning'
        );
      } catch {
        pendingAttachment = {
          name: file.name,
          sizeKB,
          type: 'Arquivo',
          isScreenshot: false,
          extractedText: ''
        };
        renderAttachmentPreview();
        showToast('Não foi possível extrair texto automático deste arquivo.', null, 'warning');
      }
      e.target.value = '';
    }

    function openDocViewerModal() {
      const doc = lastAnalyzedDoc || (pendingAttachment?.extractedText ? { name: pendingAttachment.name, type: pendingAttachment.type, text: pendingAttachment.extractedText } : null);
      if (!doc || !doc.text) return;
      document.getElementById('doc-viewer-title').textContent = `📄 ${doc.name}`;
      document.getElementById('doc-viewer-meta').textContent = `${doc.type} • ${doc.text.length.toLocaleString('pt-BR')} caracteres extraídos`;
      document.getElementById('doc-viewer-body').textContent = doc.text;
      openAnimatedModal('doc-viewer-modal');
    }

    function closeDocViewerModal() {
      closeAnimatedModal('doc-viewer-modal');
    }

    async function captureScreenForChat() {
      closeAllComposerMenus();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        showToast('Captura de tela não suportada neste navegador.', null, 'warning');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const track = stream.getVideoTracks()[0];
        const settings = track.getSettings();
        track.stop();
        pendingAttachment = {
          name: `Captura-${new Date().toLocaleTimeString('pt-BR').replace(/:/g, '-')}.png`,
          sizeKB: Math.round(((settings.width || 1280) * (settings.height || 720)) / 4096),
          type: 'image/png',
          isScreenshot: true,
          extractedText: ''
        };
        renderAttachmentPreview();
        showToast('Captura anexada à conversa!', null, 'success');
      } catch {
        showToast('Captura de tela cancelada.', null, 'info');
      }
    }

    function renderAttachmentPreview() {
      const box = document.getElementById('composer-attachment-preview');
      if (!pendingAttachment) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }
      box.classList.remove('hidden');
      const hasTxt = Boolean(pendingAttachment.extractedText && pendingAttachment.extractedText.length > 0);
      box.innerHTML = `
        <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium ux-arc-enter" style="background-color: var(--accent-soft); border-color: var(--border-color); color: var(--accent);">
          <span>${pendingAttachment.isScreenshot ? '📸' : '📄'}</span>
          <span class="max-w-[180px] truncate">${escapeHtml(pendingAttachment.name)}</span>
          <span class="opacity-70">(${pendingAttachment.sizeKB} KB)</span>
          ${hasTxt ? `<button type="button" onclick="openDocViewerModal()" class="underline font-semibold ml-1">Ver texto</button>` : ''}
          <button type="button" onclick="pendingAttachment=null; renderAttachmentPreview();" aria-label="Remover anexo" class="font-bold ml-1 hover:opacity-70">✕</button>
        </div>
      `;
    }

    function openProjectModal(ev = null) {
      document.getElementById('proj-name-input').value = '';
      document.getElementById('proj-instructions-input').value = '';
      openAnimatedModal('project-modal', ev);
    }

    function closeProjectModal() {
      closeAnimatedModal('project-modal');
    }

           // =========================================================================
    // CENTRO DE PROJETOS E ESPAÇOS DE TRABALHO (LAYOUT FIEL AO MOCKUP)
    // =========================================================================
    let projectsUiState = {
      filter: 'all',          // 'all' | 'favorites'
      search: '',
      sortBy: 'recent',       // 'recent' | 'name' | 'conversations'
      layout: 'grid',         // 'grid' | 'list'
      openedWorkspaceId: null // null = Hub Principal (padrão)
    };
    let openProjectCardMenuId = null;

    document.addEventListener('click', (e) => {
      if (openProjectCardMenuId && !e.target.closest('.project-card-menu-wrap')) {
        openProjectCardMenuId = null;
        renderProjectsView();
      }
    });

    function formatRelativeProjectDate(isoStr) {
      if (!isoStr) return 'Atualizado hoje';
      const date = new Date(isoStr);
      if (isNaN(date.getTime())) return 'Atualizado hoje';
      const now = new Date();
      const diffMs = now - date;
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMs / 3600000);
      const diffDays = Math.floor(diffMs / 86400000);

      if (diffMins < 2) return 'Atualizado agora';
      if (diffMins < 60) return `Há ${diffMins} min`;
      if (diffHours < 24 && date.getDate() === now.getDate()) return 'Atualizado hoje';
      if (diffDays === 1) return 'Atualizado ontem';
      return `Atualizado em ${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
    }

    function saveNewProject(e) {
      e.preventDefault();
      const user = getCurrentUser();
      if (!user) return;
      const name = document.getElementById('proj-name-input').value.trim().slice(0, 80);
      const instructions = document.getElementById('proj-instructions-input').value.trim().slice(0, 1500);
      if (!name) return;

      const nowIso = new Date().toISOString();
      const proj = {
        id: 'proj_' + Date.now(),
        name,
        instructions,
        favorite: false,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      user.projects.unshift(proj);
      saveCurrentUser(user);
      closeProjectModal();

      // Mantém no Hub principal para exibir todos os cards, Atividades Recentes e o botão + Novo Projeto
      projectsUiState.openedWorkspaceId = null;
      activeProjectId = proj.id;
      const banner = document.getElementById('active-project-banner');
      if (banner) {
        banner.classList.remove('hidden');
        document.getElementById('active-project-name').textContent = proj.name;
        document.getElementById('active-project-desc').textContent = proj.instructions;
      }

      switchMainView('projetos');
      renderProjectsView();
      renderConversationList();
      showToast(`Projeto "${name}" criado!`, null, 'success');
    }

    function openProjectWorkspace(projectId) {
      const user = getCurrentUser();
      if (!user) return;
      const proj = (user.projects || []).find(p => p.id === projectId);
      if (!proj) return;

      proj.lastOpenedAt = new Date().toISOString();
      saveCurrentUser(user);

      projectsUiState.openedWorkspaceId = projectId;
      openProjectCardMenuId = null;
      switchMainView('projetos');
      renderProjectsView();
    }

    function closeProjectWorkspace() {
      projectsUiState.openedWorkspaceId = null;
      renderProjectsView();
    }

    function startChatInsideProject(projectId) {
      const user = getCurrentUser();
      if (!user) return;
      const proj = (user.projects || []).find(p => p.id === projectId);
      if (!proj) return;

      activeProjectId = projectId;
      activeConversationId = null;
      pendingAttachment = null;
      renderAttachmentPreview();

      const banner = document.getElementById('active-project-banner');
      if (banner) {
        banner.classList.remove('hidden');
        document.getElementById('active-project-name').textContent = proj.name;
        document.getElementById('active-project-desc').textContent = proj.instructions;
      }

      closeAllComposerMenus();
      switchMainView('chat');
      renderConversationList();
      renderActiveConversation();
      setTimeout(() => document.getElementById('chat-input')?.focus(), 60);
      showToast(`Conversando no contexto de "${proj.name}".`, null, 'info');
    }

    function attachProjectToChat(projectId) {
      openProjectWorkspace(projectId);
    }

    function clearActiveProject() {
      activeProjectId = null;
      document.getElementById('active-project-banner')?.classList.add('hidden');
      renderConversationList();
    }

    function toggleProjectFavorite(e, projectId) {
      e?.stopPropagation();
      const user = getCurrentUser();
      if (!user) return;
      const proj = (user.projects || []).find(p => p.id === projectId);
      if (!proj) return;

      proj.favorite = !proj.favorite;
      saveCurrentUser(user);
      renderProjectsView();
    }

    function toggleProjectCardOptions(e, projectId) {
      e.stopPropagation();
      openProjectCardMenuId = openProjectCardMenuId === projectId ? null : projectId;
      renderProjectsView();
    }

    function duplicateProjectById(e, projectId) {
      e?.stopPropagation();
      openProjectCardMenuId = null;
      const user = getCurrentUser();
      if (!user) return;
      const orig = (user.projects || []).find(p => p.id === projectId);
      if (!orig) return;

      const nowIso = new Date().toISOString();
      const copy = {
        ...orig,
        id: 'proj_' + Date.now(),
        name: `${orig.name} (Cópia)`.slice(0, 80),
        favorite: false,
        createdAt: nowIso,
        updatedAt: nowIso
      };
      user.projects.unshift(copy);
      saveCurrentUser(user);
      renderProjectsView();
      renderConversationList();
      showToast(`Projeto duplicado como "${copy.name}".`, null, 'success');
    }

    function saveProjectWorkspaceInline(e, projectId) {
      e.preventDefault();
      const user = getCurrentUser();
      if (!user) return;
      const proj = (user.projects || []).find(p => p.id === projectId);
      if (!proj) return;

      const newName = (document.getElementById('ws-edit-name')?.value || '').trim().slice(0, 80);
      const newInstr = (document.getElementById('ws-edit-instructions')?.value || '').trim().slice(0, 1500);
      if (!newName) {
        showToast('O nome do projeto não pode ficar vazio.', null, 'warning');
        return;
      }

      proj.name = newName;
      proj.instructions = newInstr;
      proj.updatedAt = new Date().toISOString();
      saveCurrentUser(user);

      if (activeProjectId === projectId) {
        const bName = document.getElementById('active-project-name');
        const bDesc = document.getElementById('active-project-desc');
        if (bName) bName.textContent = proj.name;
        if (bDesc) bDesc.textContent = proj.instructions;
      }

      renderProjectsView();
      renderConversationList();
      showToast('Diretrizes do espaço de trabalho atualizadas!', null, 'success');
    }

    function deleteProject(id) {
      const user = getCurrentUser();
      if (!user) return;
      const proj = (user.projects || []).find(p => p.id === id);
      if (!proj) return;
      if (!confirm(`Deseja excluir o projeto "${proj.name}"?`)) return;

      user.projects = (user.projects || []).filter(p => p.id !== id);
      if (activeProjectId === id) clearActiveProject();
      if (projectsUiState.openedWorkspaceId === id) projectsUiState.openedWorkspaceId = null;
      saveCurrentUser(user);
      renderProjectsView();
      renderConversationList();
      showToast('Projeto removido.', null, 'info');
    }

    function renderProjectsView() {
      const user = getCurrentUser();
      const root = document.getElementById('projects-workspace-root');
      if (!user || !root) return;

      const projects = Array.isArray(user.projects) ? user.projects : [];
      const conversations = Array.isArray(user.conversations) ? user.conversations : [];

      // =====================================================================
      // VISÃO INTERNA DO ESPAÇO DE TRABALHO (AO CLICAR EM "ABRIR ESPAÇO")
      // =====================================================================
      if (projectsUiState.openedWorkspaceId) {
        const proj = projects.find(p => p.id === projectsUiState.openedWorkspaceId);
        if (!proj) {
          projectsUiState.openedWorkspaceId = null;
          renderProjectsView();
          return;
        }

        const linkedConvs = conversations.filter(c => c.projectId === proj.id);

        root.innerHTML = `
          <div class="space-y-6 text-xs text-[#F8FAFC]">
            <!-- Barra superior sempre com Voltar + Novo Projeto + Nova Conversa -->
            <div class="flex flex-wrap items-center justify-between gap-3">
              <button type="button" onclick="closeProjectWorkspace()" class="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition">
                <svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
                <span>Voltar para Projetos</span>
              </button>

              <div class="flex flex-wrap items-center gap-2">
                <button type="button" onclick="openProjectModal(event)" class="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 transition">
                  <svg class="w-3.5 h-3.5 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
                  <span>Novo Projeto</span>
                </button>
                <button type="button" onclick="startChatInsideProject('${proj.id}')" class="primary-action-btn min-h-[36px] px-4 py-1.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold inline-flex items-center gap-2 transition shadow-sm">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                  <span>Abrir no Chat →</span>
                </button>
              </div>
            </div>

            <!-- Cabeçalho do Ambiente -->
            <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 sm:p-6 flex flex-wrap items-start justify-between gap-4">
              <div class="flex items-start gap-4 min-w-0 flex-1">
                <div class="w-11 h-11 rounded-xl bg-[#10B981]/12 border border-[#10B981]/30 flex items-center justify-center shrink-0">
                  <svg class="w-5 h-5 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
                </div>
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 class="text-xl sm:text-2xl font-bold text-[#F8FAFC] truncate">${escapeHtml(proj.name)}</h2>
                    <span class="px-2 py-0.5 rounded-md bg-[#10B981]/15 border border-[#10B981]/30 text-[10px] font-semibold text-[#34D399]">
                      Ativo
                    </span>
                  </div>
                  <p class="text-[#94A3B8] leading-relaxed">
                    ${escapeHtml(proj.instructions || 'Nenhuma diretriz personalizada definida ainda.')}
                  </p>
                </div>
              </div>
            </div>

            <!-- Grid 2 Colunas: Diretrizes do Gemini + Conversas do Projeto -->
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div class="lg:col-span-5 space-y-2.5">
                <h3 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Diretrizes do Gemini</h3>
                <form onsubmit="saveProjectWorkspaceInline(event, '${proj.id}')" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-4">
                  <div class="space-y-1.5">
                    <label for="ws-edit-name" class="font-semibold text-[#F8FAFC] block">Nome do projeto</label>
                    <input id="ws-edit-name" type="text" required maxlength="80" value="${escapeHtml(proj.name)}" class="w-full px-3.5 py-2.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs text-[#F8FAFC] outline-none focus:border-[#10B981]" />
                  </div>

                  <div class="space-y-1.5">
                    <label for="ws-edit-instructions" class="font-semibold text-[#F8FAFC] block">Instruções personalizadas</label>
                    <textarea id="ws-edit-instructions" rows="5" maxlength="1500" class="w-full p-3.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs text-[#F8FAFC] leading-relaxed outline-none focus:border-[#10B981]">${escapeHtml(proj.instructions || '')}</textarea>
                  </div>

                  <div class="pt-1 flex items-center justify-between gap-2">
                    <button type="button" onclick="deleteProject('${proj.id}')" class="min-h-[36px] px-3 py-1.5 rounded-xl hover:bg-red-500/10 text-xs font-semibold text-red-400 transition">
                      Excluir
                    </button>
                    <button type="submit" class="primary-action-btn min-h-[36px] px-4 py-1.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold transition">
                      Salvar alterações
                    </button>
                  </div>
                </form>
              </div>

              <div class="lg:col-span-7 space-y-2.5">
                <div class="flex items-center justify-between">
                  <h3 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Conversas Vinculadas (${linkedConvs.length})</h3>
                  <button type="button" onclick="startChatInsideProject('${proj.id}')" class="text-[11px] font-semibold text-[#34D399] hover:underline">
                    + Nova conversa
                  </button>
                </div>

                ${linkedConvs.length ? `
                  <div class="space-y-2.5">
                    ${linkedConvs.map(c => `
                      <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981]/60 p-4 flex items-center justify-between gap-3 transition">
                        <button type="button" onclick="activeProjectId='${proj.id}'; openConversation('${c.id}');" class="min-w-0 flex-1 text-left">
                          <p class="text-sm font-bold text-[#F8FAFC] truncate">${escapeHtml(c.title || 'Conversa sem título')}</p>
                          <p class="text-[11px] text-[#94A3B8] mt-0.5">${(c.messages || []).length} mensage${(c.messages || []).length === 1 ? 'm' : 'ns'}</p>
                        </button>
                        <button type="button" onclick="activeProjectId='${proj.id}'; openConversation('${c.id}');" class="px-3 py-1.5 rounded-xl bg-[#10B981]/12 border border-[#10B981]/30 hover:bg-[#10B981] text-[11px] font-bold text-[#34D399] hover:text-[#0F1115] transition">
                          Continuar →
                        </button>
                      </div>
                    `).join('')}
                  </div>
                ` : `
                  <div class="rounded-2xl border border-dashed border-[#2A2F3A] bg-[#14171D]/60 p-8 text-center space-y-3">
                    <p class="text-sm font-bold text-[#F8FAFC]">Nenhuma conversa vinculada ainda</p>
                    <p class="text-xs text-[#94A3B8]">Inicie uma conversa para utilizar as diretrizes de "${escapeHtml(proj.name)}" no Gemini.</p>
                    <button type="button" onclick="startChatInsideProject('${proj.id}')" class="primary-action-btn min-h-[36px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold transition">
                      Iniciar conversa →
                    </button>
                  </div>
                `}
              </div>
            </div>
          </div>
        `;
        return;
      }

      // =====================================================================
      // HUB PRINCIPAL: ESPAÇOS DE TRABALHO & PROJETOS (IDÊNTICO AO MOCKUP)
      // =====================================================================
      const q = normalizeText(projectsUiState.search).trim();
      let filtered = projects.filter(p => {
        if (projectsUiState.filter === 'favorites' && !p.favorite) return false;
        if (!q) return true;
        return normalizeText(p.name).includes(q) || normalizeText(p.instructions).includes(q);
      });

      filtered.sort((a, b) => {
        if (projectsUiState.sortBy === 'name') {
          return (a.name || '').localeCompare(b.name || '', 'pt-BR');
        }
        if (projectsUiState.sortBy === 'conversations') {
          const countA = conversations.filter(c => c.projectId === a.id).length;
          const countB = conversations.filter(c => c.projectId === b.id).length;
          return countB - countA;
        }
        const dateA = new Date(a.updatedAt || a.createdAt || 0).getTime();
        const dateB = new Date(b.updatedAt || b.createdAt || 0).getTime();
        return dateB - dateA;
      });

      const recentEvents = [];
      projects.forEach(p => {
        recentEvents.push({
          type: 'project',
          id: p.id,
          title: p.name,
          subtitle: p.instructions ? 'Diretrizes personalizadas' : 'Criado notebook',
          dateIso: p.lastOpenedAt || p.updatedAt || p.createdAt
        });
      });
      conversations.filter(c => c.projectId).forEach(c => {
        const parentProj = projects.find(p => p.id === c.projectId);
        if (parentProj) {
          recentEvents.push({
            type: 'conversation',
            id: c.id,
            projectId: parentProj.id,
            title: parentProj.name,
            subtitle: c.title || 'Nova conversa',
            dateIso: c.createdAt
          });
        }
      });
      recentEvents.sort((a, b) => new Date(b.dateIso || 0).getTime() - new Date(a.dateIso || 0).getTime());

      root.innerHTML = `
        <div class="space-y-6 text-xs text-[#F8FAFC]">
          <!-- 1. Cabeçalho Superior -->
          <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div class="max-w-2xl space-y-1">
              <h2 class="text-2xl font-bold tracking-tight text-[#F8FAFC]">Espaços de Trabalho & Projetos</h2>
              <p class="text-xs text-[#94A3B8] leading-relaxed">
                Organize seus estudos, trabalhos e atividades. Crie ambientes personalizados para conversar com o Gemini, armazenar instruções e manter o contexto de cada projeto.
              </p>
            </div>
            <button type="button" onclick="openProjectModal(event)" class="primary-action-btn shrink-0 min-h-[38px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold inline-flex items-center gap-2 shadow-sm transition">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
              <span>Novo Projeto</span>
            </button>
          </div>

          <!-- 2. Barra de Filtros, Pesquisa, Ordenação e Grade/Lista -->
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <button type="button" onclick="projectsUiState.filter='all'; renderProjectsView();" class="min-h-[34px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition ${projectsUiState.filter === 'all' ? 'bg-[#1A1D24] border border-[#2A2F3A] text-[#F8FAFC]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'}">
                <svg class="w-3.5 h-3.5 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/></svg>
                <span>Todos os Projetos</span>
              </button>
              <button type="button" onclick="projectsUiState.filter='favorites'; renderProjectsView();" class="min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${projectsUiState.filter === 'favorites' ? 'bg-[#1A1D24] border border-[#2A2F3A] text-[#F8FAFC]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'}">
                <span>☆</span>
                <span>Favoritos</span>
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-2 flex-1 sm:flex-initial justify-end">
              <div class="relative min-w-[200px] flex-1 sm:flex-initial">
                <svg class="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                <input
                  type="text"
                  value="${escapeHtml(projectsUiState.search)}"
                  oninput="projectsUiState.search=this.value; renderProjectsView();"
                  placeholder="Pesquisar projetos..."
                  class="w-full min-h-[34px] pl-8 pr-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#14171D] text-xs text-[#F8FAFC] placeholder-[#64748B] outline-none focus:border-[#10B981]"
                />
              </div>

              <select onchange="projectsUiState.sortBy=this.value; renderProjectsView();" aria-label="Ordenar projetos por" class="min-h-[34px] px-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#14171D] text-xs text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer">
                <option value="recent" ${projectsUiState.sortBy === 'recent' ? 'selected' : ''}>Ordenar por: Recentes</option>
                <option value="name" ${projectsUiState.sortBy === 'name' ? 'selected' : ''}>Ordenar por: Nome (A–Z)</option>
                <option value="conversations" ${projectsUiState.sortBy === 'conversations' ? 'selected' : ''}>Ordenar por: Conversas</option>
              </select>

              <div class="inline-flex rounded-xl border border-[#2A2F3A] bg-[#14171D] p-0.5">
                <button type="button" onclick="projectsUiState.layout='grid'; renderProjectsView();" aria-label="Grade" title="Grade" class="p-1.5 rounded-lg transition ${projectsUiState.layout === 'grid' ? 'bg-[#2A2F3A] text-[#F8FAFC]' : 'text-[#64748B] hover:text-[#F8FAFC]'}">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>
                </button>
                <button type="button" onclick="projectsUiState.layout='list'; renderProjectsView();" aria-label="Lista" title="Lista" class="p-1.5 rounded-lg transition ${projectsUiState.layout === 'list' ? 'bg-[#2A2F3A] text-[#F8FAFC]' : 'text-[#64748B] hover:text-[#F8FAFC]'}">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/></svg>
                </button>
              </div>
            </div>
          </div>

          <!-- 3. Grade de Cards de Projetos (Estilo Foto 1) -->
          ${filtered.length ? `
            <div class="${projectsUiState.layout === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 gap-4' : 'flex flex-col gap-3'}">
              ${filtered.map(p => {
                const linkedCount = conversations.filter(c => c.projectId === p.id).length;
                const hasInstructions = Boolean(p.instructions && p.instructions.trim());
                const isMenuOpen = openProjectCardMenuId === p.id;

                return `
                  <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981]/50 p-5 flex flex-col justify-between gap-4 transition relative">
                    <div class="space-y-2.5">
                      <!-- Linha superior: Tag Notebook + Menu 3 pontinhos -->
                      <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2 text-[11px] text-[#94A3B8]">
                          <svg class="w-3.5 h-3.5 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
                          <span>Notebook</span>
                        </div>

                        <div class="flex items-center gap-1 project-card-menu-wrap relative">
                          <button type="button" onclick="toggleProjectFavorite(event, '${p.id}')" title="${p.favorite ? 'Remover dos favoritos' : 'Favoritar'}" class="w-7 h-7 rounded-lg hover:bg-[#1A1D24] flex items-center justify-center text-xs ${p.favorite ? 'text-amber-400' : 'text-[#64748B] hover:text-[#F8FAFC]'} transition">
                            ${p.favorite ? '★' : '☆'}
                          </button>
                          <button type="button" onclick="toggleProjectCardOptions(event, '${p.id}')" aria-label="Opções" class="w-7 h-7 rounded-lg hover:bg-[#1A1D24] flex items-center justify-center text-[#94A3B8] hover:text-[#F8FAFC] transition">
                            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
                          </button>

                          ${isMenuOpen ? `
                            <div class="absolute right-0 top-8 z-40 w-44 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] shadow-2xl text-xs text-[#F8FAFC]">
                              <button type="button" onclick="openProjectWorkspace('${p.id}')" class="w-full px-3.5 py-2 text-left hover:bg-white/[0.06]">
                                Editar diretrizes
                              </button>
                              <button type="button" onclick="duplicateProjectById(event, '${p.id}')" class="w-full px-3.5 py-2 text-left hover:bg-white/[0.06]">
                                Duplicar projeto
                              </button>
                              <button type="button" onclick="deleteProject('${p.id}')" class="w-full px-3.5 py-2 text-left text-red-400 hover:bg-red-500/10">
                                Excluir projeto
                              </button>
                            </div>
                          ` : ''}
                        </div>
                      </div>

                      <!-- Título e Descrição -->
                      <div class="space-y-1.5">
                        <h3 class="text-base font-bold text-[#F8FAFC] truncate">${escapeHtml(p.name)}</h3>
                        <p class="text-xs text-[#94A3B8] leading-relaxed line-clamp-2">
                          ${escapeHtml(p.instructions || 'Ambiente personalizado para conversar com o Gemini mantendo o contexto deste projeto.')}
                        </p>
                      </div>

                      <!-- Metadados (Instruções Ativas • Conversas • Atualizado hoje) -->
                      <div class="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
                        <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ${hasInstructions ? 'bg-[#10B981]/12 text-[#34D399] font-medium' : 'bg-[#1A1D24] text-[#64748B]'}">
                          <span class="w-1.5 h-1.5 rounded-full ${hasInstructions ? 'bg-[#10B981]' : 'bg-[#64748B]'}"></span>
                          ${hasInstructions ? 'Instruções Ativas' : 'Sem diretrizes'}
                        </span>
                        <span class="inline-flex items-center gap-1 text-[#94A3B8]">
                          <svg class="w-3.5 h-3.5 text-[#64748B]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                          ${linkedCount} conversa${linkedCount === 1 ? '' : 's'}
                        </span>
                        <span class="text-[#64748B]">${formatRelativeProjectDate(p.updatedAt || p.createdAt)}</span>
                      </div>
                    </div>

                    <!-- Ação Principal à Direita (Igual à Foto 1) -->
                    <div class="pt-2 flex items-center justify-end">
                      <button type="button" onclick="openProjectWorkspace('${p.id}')" class="inline-flex items-center gap-1.5 text-xs font-bold text-[#34D399] hover:text-[#10B981] transition">
                        <span>Abrir espaço de trabalho</span>
                        <span>→</span>
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="rounded-2xl border border-dashed border-[#2A2F3A] bg-[#14171D]/60 p-8 text-center space-y-3">
              <p class="text-sm font-bold text-[#F8FAFC]">${projects.length ? 'Nenhum projeto encontrado para este filtro' : 'Nenhum espaço de trabalho criado ainda'}</p>
              <p class="text-xs text-[#94A3B8] max-w-md mx-auto">Crie notebooks temáticos para organizar seus estudos, trabalhos e diretrizes do Gemini.</p>
              <button type="button" onclick="openProjectModal(event)" class="primary-action-btn min-h-[36px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold transition">
                + Novo Projeto
              </button>
            </div>
          `}

          <!-- 4. Rodapé em 2 Colunas: Atividades Recentes (Esquerda) + Recursos & Notebooks (Direita) -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
            <div class="lg:col-span-6 space-y-2.5">
              <h3 class="text-sm font-bold text-[#F8FAFC]">Atividades Recentes</h3>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 divide-y divide-[#2A2F3A]">
                ${recentEvents.length ? recentEvents.slice(0, 3).map((ev, idx) => `
                  <button type="button" onclick="${ev.type === 'project' ? `openProjectWorkspace('${ev.id}')` : `activeProjectId='${ev.projectId}'; openConversation('${ev.id}');`}" class="w-full ${idx === 0 ? 'pb-3' : idx === recentEvents.slice(0, 3).length - 1 ? 'pt-3' : 'py-3'} flex items-center justify-between gap-3 text-left hover:opacity-85 transition">
                    <div class="flex items-start gap-3 min-w-0">
                      <svg class="w-4 h-4 text-[#94A3B8] mt-0.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
                      <div class="min-w-0">
                        <p class="text-xs font-bold text-[#F8FAFC] truncate">${escapeHtml(ev.title)}</p>
                        <p class="text-[11px] text-[#94A3B8] truncate mt-0.5">${escapeHtml(ev.subtitle)}</p>
                      </div>
                    </div>
                    <span class="text-[11px] text-[#64748B] shrink-0">${formatRelativeProjectDate(ev.dateIso)}</span>
                  </button>
                `).join('') : `
                  <p class="text-xs text-[#64748B] py-4 text-center">Suas atividades recentes nos projetos aparecerão aqui.</p>
                `}
              </div>
            </div>

            <div class="lg:col-span-6 space-y-2.5">
              <h3 class="text-sm font-bold text-[#F8FAFC]">Recursos & Notebooks</h3>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button type="button" onclick="openProjectModal(event)" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-2.5 transition">
                  <svg class="w-5 h-5 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
                  <p class="text-xs font-bold text-[#F8FAFC] leading-snug">Notebooks (Contexto)</p>
                </button>

                <button type="button" onclick="openSettings('ia', event)" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-2.5 transition">
                  <svg class="w-5 h-5 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/></svg>
                  <p class="text-xs font-bold text-[#F8FAFC] leading-snug">Diretrizes do Gemini</p>
                </button>

                <button type="button" onclick="openNexusHistoryModal(event)" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-2.5 transition">
                  <svg class="w-5 h-5 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                  <p class="text-xs font-bold text-[#F8FAFC] leading-snug">Histórico de Conversas</p>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

        let openNotebookMenuId = null;

    function toggleNotebookOptionsMenu(e, projectId) {
      e.stopPropagation();
      openNotebookMenuId = openNotebookMenuId === projectId ? null : projectId;
      renderConversationList();
    }

    document.addEventListener('click', (e) => {
      if (openNotebookMenuId && !e.target.closest('.notebook-menu-container')) {
        openNotebookMenuId = null;
        renderConversationList();
      }
    });

    function renameProjectPrompt(e, projectId) {
      e.stopPropagation();
      openNotebookMenuId = null;
      const user = getCurrentUser();
      if (!user) return;
      const proj = (user.projects || []).find(p => p.id === projectId);
      if (!proj) return;

      const newName = prompt('Novo nome do notebook:', proj.name);
      if (newName === null) {
        renderConversationList();
        return;
      }

      const trimmed = newName.trim().slice(0, 80);
      if (!trimmed) {
        showToast('O nome do notebook não pode ficar vazio.', null, 'warning');
        renderConversationList();
        return;
      }

      proj.name = trimmed;
      saveCurrentUser(user);

      if (activeProjectId === projectId) {
        const bannerName = document.getElementById('active-project-name');
        if (bannerName) bannerName.textContent = proj.name;
      }

      renderProjectsView();
      renderConversationList();
      showToast(`Notebook renomeado para "${trimmed}".`, null, 'success');
    }

    function confirmDeleteProjectFromSidebar(e, projectId) {
      e.stopPropagation();
      openNotebookMenuId = null;
      const user = getCurrentUser();
      if (!user) return;
      const proj = (user.projects || []).find(p => p.id === projectId);
      if (!proj) return;

      const confirmed = confirm(`Tem certeza que deseja excluir o projeto "${proj.name}"?\n\nEssa ação removerá o notebook permanentemente.`);
      if (!confirmed) {
        renderConversationList();
        return;
      }

      deleteProject(projectId);
    }

    // =========================================================================
    // 10. AGENDA DE ROTINA, LEMBRETES NA ABA E EXPORTAÇÃO .ICS
    // =========================================================================
    function addMinutesToTimeStr(timeStr, addMin = 30) {
      const [h, m] = (timeStr || '08:00').split(':').map(Number);
      const total = (h * 60 + m + addMin) % (24 * 60);
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }

    function addDaysToTimeStr(timeStr, endTimeStr) {
      if (endTimeStr && /^\d{2}:\d{2}$/.test(endTimeStr)) {
        const [sh, sm] = timeStr.split(':').map(Number);
        const [eh, em] = endTimeStr.split(':').map(Number);
        if (eh * 60 + em > sh * 60 + sm) return endTimeStr;
      }
      return addMinutesToTimeStr(timeStr, 30);
    }

    function quickAddRoutine(title, time, daysOfWeek) {
      const user = getCurrentUser();
      if (!user) return;
      const exists = user.routines.some(r => normalizeText(r.title) === normalizeText(title));
      if (exists) {
        showToast(`"${title}" já está na sua rotina.`, null, 'info');
        return;
      }
      user.routines.push({ id: 'rot_' + Date.now() + '_' + Math.floor(Math.random() * 1000), title, time, endTime: '', daysOfWeek });
      user.routines.sort((a, b) => a.time.localeCompare(b.time));
      saveCurrentUser(user);
      renderRoutineManager();
      renderDailyChecklist();
      refreshAnalyticsViews();
      pulseChangeAwareness('toggle-checklist-btn');
      showToast(`"${title}" adicionado à rotina!`, null, 'success');
    }
      function formatTimeMask(input) {
    let digits = input.value.replace(/\D/g, '').slice(0, 4);
    if (digits.length >= 3) {
      input.value = digits.slice(0, 2) + ':' + digits.slice(2);
    } else {
      input.value = digits;
    }
  }

    function addRoutineItem(e) {
  e.preventDefault();
  const user = getCurrentUser();
  if (!user) return;
  const titleInput = document.getElementById('routine-title-input');
  const descInput = document.getElementById('routine-desc-input');
  const timeInput = document.getElementById('routine-time-input');
  const endTimeInput = document.getElementById('routine-endtime-input');
  const durationInput = document.getElementById('routine-duration-input');
  const priorityInput = document.getElementById('routine-priority-input');

  const title = titleInput.value.trim().slice(0, 120);
  const description = (descInput?.value || '').trim().slice(0, 160);
  const time = timeInput.value || '08:00';
  const endTime = endTimeInput.value || '';
  const durationMinutes = Number(durationInput?.value) || 60;
  const priority = priorityInput?.value || 'Média';
  const selectedDays = Array.from(document.querySelectorAll('#new-routine-days input:checked')).map(cb => Number(cb.value));
  const category = document.getElementById('routine-category-input')?.value || 'Geral';

  if (!title) return;
  if (!selectedDays.length) {
    showToast('Selecione pelo menos 1 dia da semana.', null, 'warning');
    return;
  }

  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timeRegex.test(time.trim())) {
    showToast('Digite um horário de início válido (ex: 08:30).', null, 'warning');
    return;
  }
  if (endTime.trim() && !timeRegex.test(endTime.trim())) {
    showToast('Digite um horário de término válido (ex: 09:30).', null, 'warning');
    return;
  }

  if (endTime) {
    const [sh, sm] = time.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    if (eh * 60 + em <= sh * 60 + sm) {
      showToast('O horário de término deve ser posterior ao horário de início.', null, 'warning');
      return;
    }
  }

  user.routines.push({
    id: 'rot_' + Date.now(),
    title,
    description,
    time,
    endTime,
    daysOfWeek: selectedDays,
    category,
    priority,
    durationMinutes
  });
  user.routines.sort((a, b) => a.time.localeCompare(b.time));
  saveCurrentUser(user);

  titleInput.value = '';
  if (descInput) descInput.value = '';
  endTimeInput.value = '';
  toggleHabitFormDrawer(false);

  renderRoutineManager();
  renderDailyChecklist();
  refreshAnalyticsViews();
  pulseChangeAwareness('toggle-checklist-btn');
  showToast(`Atividade "${title}" adicionada!`, null, 'success');
}

      function editRoutineItem(id) {
      const user = getCurrentUser();
      if (!user) return;
      const item = user.routines.find(r => r.id === id);
      if (!item) return;

      document.getElementById('edit-routine-id').value = item.id;
      document.getElementById('edit-routine-title').value = item.title;
      document.getElementById('edit-routine-time').value = item.time;
      document.getElementById('edit-routine-endtime').value = item.endTime || '';
      const catEl = document.getElementById('edit-routine-category');
      if (catEl) catEl.value = item.category || 'Geral';

      const activeDays = Array.isArray(item.daysOfWeek) && item.daysOfWeek.length
        ? item.daysOfWeek
        : [0, 1, 2, 3, 4, 5, 6];

      document.querySelectorAll('#edit-routine-days input[type="checkbox"]').forEach(cb => {
        cb.checked = activeDays.includes(Number(cb.value));
      });

      openAnimatedModal('edit-routine-modal');
    }

    function closeEditRoutineModal() {
      closeAnimatedModal('edit-routine-modal');
    }

    function selectEditRoutinePresetDays(daysArray) {
      document.querySelectorAll('#edit-routine-days input[type="checkbox"]').forEach(cb => {
        cb.checked = daysArray.includes(Number(cb.value));
      });
    }

    function saveEditedRoutineItem(e) {
      e.preventDefault();
      const user = getCurrentUser();
      if (!user) return;

      const id = document.getElementById('edit-routine-id').value;
      const item = user.routines.find(r => r.id === id);
      if (!item) return;

      const cleanTitle = document.getElementById('edit-routine-title').value.trim().slice(0, 120);
      const cleanTime = document.getElementById('edit-routine-time').value.trim();
      const cleanEnd = document.getElementById('edit-routine-endtime').value.trim();
      const selectedDays = Array.from(document.querySelectorAll('#edit-routine-days input:checked')).map(cb => Number(cb.value));

      if (!cleanTitle) {
        showToast('O nome da atividade não pode ficar vazio.', null, 'warning');
        return;
      }
      if (!selectedDays.length) {
        showToast('Selecione pelo menos 1 dia da semana.', null, 'warning');
        return;
      }

      const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!timeRegex.test(cleanTime)) {
        showToast('Digite um horário de início válido (ex: 08:30).', null, 'warning');
        return;
      }
      if (cleanEnd) {
        if (!timeRegex.test(cleanEnd)) {
          showToast('Digite um horário de término válido (ex: 09:30).', null, 'warning');
          return;
        }
        const [sh, sm] = cleanTime.split(':').map(Number);
        const [eh, em] = cleanEnd.split(':').map(Number);
        if (eh * 60 + em <= sh * 60 + sm) {
          showToast('O horário de término deve ser posterior ao início.', null, 'warning');
          return;
        }
      }

      item.title = cleanTitle;
      item.time = cleanTime;
      item.endTime = cleanEnd;
      item.daysOfWeek = selectedDays;
      item.category = document.getElementById('edit-routine-category')?.value || 'Geral';

      user.routines.sort((a, b) => a.time.localeCompare(b.time));
      saveCurrentUser(user);
      closeEditRoutineModal();
      renderRoutineManager();
      renderDailyChecklist();
      refreshAnalyticsViews();
      showToast(`"${cleanTitle}" atualizado com sucesso!`, null, 'success');
    }

    function removeRoutineItem(id) {
      const user = getCurrentUser();
      if (!user) return;
      const removedItem = user.routines.find(r => r.id === id);
      if (!removedItem) return;

      if (!confirm(`Deseja remover "${removedItem.title}" da sua rotina?`)) return;

      const removedLogs = {};
      Object.keys(user.logs).forEach(dateKey => {
        if (user.logs[dateKey] && id in user.logs[dateKey]) {
          removedLogs[dateKey] = user.logs[dateKey][id];
          delete user.logs[dateKey][id];
        }
      });

      user.routines = user.routines.filter(r => r.id !== id);
      saveCurrentUser(user);
      renderRoutineManager();
      renderDailyChecklist();
      refreshAnalyticsViews();

      showToast(`"${removedItem.title}" removido.`, () => {
        const u = getCurrentUser();
        if (!u) return;
        u.routines.push(removedItem);
        u.routines.sort((a, b) => a.time.localeCompare(b.time));
        Object.entries(removedLogs).forEach(([d, val]) => {
          if (!u.logs[d]) u.logs[d] = {};
          u.logs[d][id] = val;
        });
        saveCurrentUser(u);
        renderRoutineManager();
        renderDailyChecklist();
        refreshAnalyticsViews();
        showToast(`"${removedItem.title}" restaurado!`, null, 'success');
      }, 'info');
    }

       let activeRoutineCategoryFilter = 'Todas';

    function setRoutineCategoryFilter(category) {
      activeRoutineCategoryFilter = category;
      renderRoutineManager();
    }

       function toggleRoutineLog(routineId) {
  const user = getCurrentUser();
  if (!user) return;
  const targetDate = activeDateStr || getLocalDateISO();
  if (!user.logs[targetDate] || Array.isArray(user.logs[targetDate])) user.logs[targetDate] = {};
  user.logs[targetDate][routineId] = !user.logs[targetDate][routineId];
  saveCurrentUser(user);
  renderDailyChecklist();
  renderRoutineManager();
  refreshAnalyticsViews();
  checkHardDaySuggestion();
}

    function getWeeklyHabitProgress(user, habit) {
  const days = Array.isArray(habit.daysOfWeek) && habit.daysOfWeek.length ? habit.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
  const now = new Date();
  const day = now.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday);

  let doneCount = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = getLocalDateISO(d);
    const log = user.logs?.[iso];
    const isDone = Array.isArray(log) ? log.includes(habit.id) : Boolean(log && log[habit.id]);
    if (isDone) doneCount++;
  }
  return { done: doneCount, total: days.length };
}

function renderRoutineOverviewBar() {
  const user = getCurrentUser();
  if (!user) return;

  const todayISO = getLocalDateISO(new Date());
  const todayDow = new Date().getDay();
  const dayLog = user.logs?.[todayISO] || {};
  const isHabitDoneToday = (id) => Array.isArray(dayLog) ? dayLog.includes(id) : Boolean(dayLog[id]);

  // 1. Hábitos agendados para hoje e concluídos hoje
  const todayRoutines = (user.routines || [])
    .filter(r => (Array.isArray(r.daysOfWeek) && r.daysOfWeek.length ? r.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]).includes(todayDow))
    .sort((a, b) => a.time.localeCompare(b.time));

  const doneTodayCount = todayRoutines.filter(r => isHabitDoneToday(r.id)).length;

  // 2. Tarefas pendentes na Caixa de Entrada
  const pendingInbox = (user.inboxTasks || []).filter(t => !t.done).length;

  // 3. Tempo total planejado hoje
  let totalMinutes = 0;
  todayRoutines.forEach(r => {
    if (r.durationMinutes) {
      totalMinutes += Number(r.durationMinutes);
    } else if (r.endTime && /^\d{2}:\d{2}$/.test(r.endTime)) {
      const [sh, sm] = r.time.split(':').map(Number);
      const [eh, em] = r.endTime.split(':').map(Number);
      const diff = (eh * 60 + em) - (sh * 60 + sm);
      totalMinutes += diff > 0 ? diff : 60;
    } else {
      totalMinutes += 60;
    }
  });
  const hrs = Math.floor(totalMinutes / 60);
  const mins = String(totalMinutes % 60).padStart(2, '0');

  // 4. Próxima atividade pendente hoje
  const nextPending = todayRoutines.find(r => !isHabitDoneToday(r.id));

  const elDone = document.getElementById('overview-habits-done');
  const elInbox = document.getElementById('overview-inbox-pending');
  const elTime = document.getElementById('overview-planned-time');
  const elNext = document.getElementById('overview-next-activity');

  if (elDone) elDone.textContent = `${doneTodayCount} de ${todayRoutines.length}`;
  if (elInbox) elInbox.textContent = String(pendingInbox);
  if (elTime) elTime.textContent = `${hrs}h${mins}`;
  if (elNext) {
    if (nextPending) {
      elNext.textContent = `${nextPending.title} — ${nextPending.time}`;
      elNext.className = 'inline-block max-w-full truncate mt-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-xs font-bold text-amber-300';
    } else {
      elNext.textContent = todayRoutines.length ? 'Concluído por hoje' : 'Nenhuma atividade hoje';
      elNext.className = 'inline-block max-w-full truncate mt-1 px-2 py-0.5 rounded-md bg-[#10B981]/10 border border-[#10B981]/25 text-xs font-bold text-[#34D399]';
    }
  }
}

        function renderRoutineManager() {
      const user = getCurrentUser();
      const box = document.getElementById('routine-list-container');
      const onboardingBox = document.getElementById('routine-onboarding-box');
      const countBadge = document.getElementById('routine-active-count');
      if (!user || !box) return;

      if (onboardingBox) {
        onboardingBox.classList.toggle('hidden', user.routines.length > 0);
      }

      const todayISO = getLocalDateISO(new Date());
      const todayDow = new Date().getDay();
      const dayLogObj = user.logs[todayISO] || {};
      const doneSet = new Set(Array.isArray(dayLogObj) ? dayLogObj : Object.keys(dayLogObj).filter(k => dayLogObj[k]));


      // Extrai categorias usadas para mostrar filtro discreto apenas se houver mais de 1 categoria
      const usedCategories = Array.from(new Set(user.routines.map(r => r.category || 'Geral')));
      const showCategoryFilters = usedCategories.length > 1 || activeRoutineCategoryFilter !== 'Todas';

      const filteredRoutines = activeRoutineCategoryFilter === 'Todas'
        ? user.routines
        : user.routines.filter(r => (r.category || 'Geral') === activeRoutineCategoryFilter);

      if (countBadge) {
        countBadge.textContent = `${user.routines.length} ${user.routines.length === 1 ? 'ativo' : 'ativos'}`;
      }

      const filterBarHtml = showCategoryFilters ? `
        <div class="flex flex-wrap items-center gap-1.5 pb-2">
          ${['Todas', ...usedCategories].map(cat => {
            const isSelected = activeRoutineCategoryFilter === cat;
            return `<button type="button" onclick="setRoutineCategoryFilter('${escapeHtml(cat)}')" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${isSelected ? 'bg-[#10B981] text-[#0F1115]' : 'bg-[#1A1D24] border border-[#2A2F3A] text-[#94A3B8] hover:text-[#F8FAFC]'}">${escapeHtml(cat)}</button>`;
          }).join('')}
        </div>
      ` : '';

      if (!filteredRoutines.length) {
        box.innerHTML = filterBarHtml + `
          <div class="rounded-2xl border border-dashed border-[#2A2F3A] bg-[#14171D]/50 p-6 text-center space-y-1.5">
            <p class="text-xs font-semibold text-[#94A3B8]">Nenhum hábito encontrado nesta visualização.</p>
            <p class="text-[11px] text-[#64748B]">Clique em "+ Criar novo hábito" acima para adicionar uma atividade recorrente.</p>
          </div>
        `;
        renderRoutineTimeline();
        if (typeof renderInboxTasks === 'function') renderInboxTasks();
        return;
      }

      const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

            box.innerHTML = filterBarHtml + filteredRoutines.map(r => {
        const days = Array.isArray(r.daysOfWeek) && r.daysOfWeek.length ? r.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
        const daysLabel = days.length === 7 ? 'Todos os dias' : days.map(d => dayNames[d]).join(', ');
        const isScheduledToday = days.includes(todayDow);
        const isDoneToday = doneSet.has(r.id);
        const categoryLabel = r.category && r.category !== 'Geral' ? r.category : '';
        const weeklyProg = getWeeklyHabitProgress(user, r);

        const dotsHtml = Array.from({ length: weeklyProg.total }).map((_, idx) =>
          `<span class="w-2 h-2 rounded-full ${idx < weeklyProg.done ? 'bg-[#10B981]' : 'bg-[#2A2F3A]'}"></span>`
        ).join('');

        return `
          <div class="rounded-2xl border transition p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3 ${isDoneToday ? 'border-[#10B981]/35 bg-[#14171D]/90' : 'border-[#2A2F3A] bg-[#14171D] hover:border-[#3A4150]'}">
            <div class="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
              ${isScheduledToday ? `
                <button type="button" onclick="toggleRoutineLog('${r.id}')" title="${isDoneToday ? 'Desmarcar conclusão de hoje' : 'Marcar como concluído hoje'}" class="mt-0.5 sm:mt-0 w-6 h-6 rounded-lg border flex items-center justify-center text-xs font-bold shrink-0 transition ${isDoneToday ? 'bg-[#10B981] border-[#10B981] text-[#0F1115]' : 'border-[#64748B] hover:border-[#10B981] text-transparent'}">✓</button>
              ` : `
                <span class="mt-0.5 sm:mt-0 w-6 h-6 rounded-lg border border-[#2A2F3A] bg-[#1A1D24]/50 flex items-center justify-center text-[10px] text-[#64748B] shrink-0" title="Não agendado para hoje">•</span>
              `}

              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex items-center gap-2 flex-wrap">
                  <p class="text-sm font-bold truncate ${isDoneToday ? 'text-[#F8FAFC]' : 'text-[#F8FAFC]'}">${escapeHtml(r.title)}</p>
                  ${categoryLabel ? `<span class="px-2 py-0.5 rounded-md bg-[#1A1D24] border border-[#2A2F3A] text-[10px] font-medium text-[#94A3B8]">${escapeHtml(categoryLabel)}</span>` : ''}
                </div>

                <div class="flex flex-wrap items-center gap-2.5 text-xs">
                  <span class="px-2 py-0.5 rounded-md bg-[#10B981]/10 border border-[#10B981]/25 font-mono font-bold text-[#34D399]">
                    ${escapeHtml(r.time)}${r.endTime ? ` – ${escapeHtml(r.endTime)}` : ''}
                  </span>
                  <span class="text-[#94A3B8]">${escapeHtml(daysLabel)}</span>
                  <div class="flex items-center gap-1 pl-1" title="Progresso semanal: ${weeklyProg.done} de ${weeklyProg.total} dias">
                    ${dotsHtml}
                    <span class="text-[11px] font-mono text-[#64748B] ml-1">${weeklyProg.done}/${weeklyProg.total}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" onclick="toggleHabitSubtasksPanel('${r.id}')" class="min-h-[34px] text-xs px-2.5 py-1 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-[#94A3B8] hover:text-[#34D399] font-medium">
                Passos${Array.isArray(r.subtasks) && r.subtasks.length ? ` (${r.subtasks.filter(s => s.done).length}/${r.subtasks.length})` : ''}
              </button>
              <button type="button" onclick="openFocusTimer('${r.id}')" class="min-h-[34px] px-3 py-1.5 rounded-xl bg-[#10B981]/12 border border-[#10B981]/30 hover:bg-[#10B981]/20 text-xs font-bold text-[#34D399] flex items-center gap-1.5 transition">
                <span>▶</span><span>Foco</span>
              </button>
              <button type="button" onclick="editRoutineItem('${r.id}')" class="min-h-[34px] px-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:text-[#F8FAFC] text-xs font-semibold text-[#94A3B8] transition">Editar</button>
              <button type="button" onclick="removeRoutineItem('${r.id}')" class="min-h-[34px] px-2.5 py-1.5 rounded-xl hover:bg-red-500/10 text-xs font-semibold text-red-400/90 hover:text-red-400 transition">Remover</button>
            </div>
            ${expandedHabitSubtasks[r.id] ? `
              <div class="w-full mt-3 pt-3 border-t border-[#2A2F3A] space-y-2.5">
                <div class="space-y-1.5">
                  ${(r.subtasks || []).length ? (r.subtasks || []).map(sub => `
                    <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0F1115] border border-[#2A2F3A] text-xs">
                      <label class="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                        <input type="checkbox" ${sub.done ? 'checked' : ''} onchange="toggleHabitSubtaskDone('${r.id}', '${sub.id}')" class="accent-[#10B981] rounded cursor-pointer" />
                        <span class="truncate ${sub.done ? 'line-through text-[#64748B]' : 'text-[#F8FAFC]'}">${escapeHtml(sub.title)}</span>
                      </label>
                      <button type="button" onclick="removeHabitSubtask('${r.id}', '${sub.id}')" aria-label="Remover passo" class="text-[#64748B] hover:text-red-400 px-1 text-xs">✕</button>
                    </div>
                  `).join('') : '<p class="text-[11px] text-[#64748B]">Quebre esta atividade em micro-passos fáceis de começar.</p>'}
                </div>
                <form onsubmit="addHabitSubtask(event, '${r.id}')" class="flex items-center gap-2">
                  <input id="subtask-input-${r.id}" type="text" maxlength="100" placeholder="Ex: 1. Revisar anotações..." class="flex-1 px-3 py-1.5 rounded-lg bg-[#0F1115] border border-[#2A2F3A] text-xs text-[#F8FAFC] placeholder:text-[#64748B] outline-none focus:border-[#10B981]" />
                  <button type="submit" class="px-3 py-1.5 rounded-lg bg-[#10B981]/15 border border-[#10B981]/40 hover:bg-[#10B981]/25 text-xs font-bold text-[#34D399]">+ Passo</button>
                </form>
              </div>
            ` : ''}
          </div>
        `;
      }).join('');

      renderRoutineTimeline();
      renderRoutineOverviewBar();
      if (typeof renderInboxTasks === 'function') renderInboxTasks();
    }

    function getNextValidDateCompact(daysOfWeek) {
      const validDays = Array.isArray(daysOfWeek) && daysOfWeek.length ? daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
      const cursor = new Date();
      for (let i = 0; i < 7; i++) {
        if (validDays.includes(cursor.getDay())) {
          return getLocalDateISO(cursor).replace(/-/g, '');
        }
        cursor.setDate(cursor.getDate() + 1);
      }
      return getLocalDateISO(new Date()).replace(/-/g, '');
    }

    function exportRoutineICS() {
      const user = getCurrentUser();
      if (!user || !user.routines.length) {
        showToast('Adicione pelo menos 1 atividade na rotina antes de exportar.', null, 'warning');
        return;
      }
      const nowCompact = getLocalDateISO(new Date()).replace(/-/g, '');
      const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Nexus//Rotina e Produtividade v4.1//PT-BR',
        'CALSCALE:GREGORIAN'
      ];

      user.routines.forEach(r => {
        const [hh, mm] = (r.time || '08:00').split(':');
        const endStr = addDaysToTimeStr(r.time || '08:00', r.endTime);
        const [eh, em] = endStr.split(':');
        const validDays = r.daysOfWeek || [0, 1, 2, 3, 4, 5, 6];
        const byDay = validDays.map(d => ICS_DAY_CODES[d]).join(',');
        const startCompact = getNextValidDateCompact(validDays);

        lines.push(
          'BEGIN:VEVENT',
          `UID:${r.id}@nexus.local`,
          `DTSTAMP:${nowCompact}T090000Z`,
          `DTSTART:${startCompact}T${hh}${mm}00`,
          `DTEND:${startCompact}T${eh}${em}00`,
          `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`,
          `SUMMARY:${r.title.replace(/[,;]/g, ' ')}`,
          'END:VEVENT'
        );
      });
      lines.push('END:VCALENDAR');

      const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexus-rotina-${getLocalDateISO()}.ics`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Calendário .ics exportado no próximo dia válido!', null, 'success');
    }
        // =========================================================================
    // MOTOR DE LINGUAGEM NATURAL PARA CAPTURA RÁPIDA DE HÁBITOS (ESTILO TODOIST)
    // =========================================================================
    function parseNaturalLanguageRoutine(rawInput) {
      const original = String(rawInput || '').trim();
      if (!original) return null;

      let working = original;
      let startTime = '08:00';
      let endTime = '';
      let hasExplicitTime = false;

      // 1. Detecta intervalo de horário (ex: "das 14:00 às 15:30" ou "14h as 15h")
      const rangeRegex = /\b(?:das?\s*)?([01]?\d|2[0-3])(?:[:h]([0-5]\d))?\s*(?:às|as|-|até|ate)\s*([01]?\d|2[0-3])(?:[:h]([0-5]\d))?\b/i;
      const rangeMatch = working.match(rangeRegex);
      if (rangeMatch) {
        startTime = `${String(rangeMatch[1]).padStart(2, '0')}:${rangeMatch[2] || '00'}`;
        endTime = `${String(rangeMatch[3]).padStart(2, '0')}:${rangeMatch[4] || '00'}`;
        hasExplicitTime = true;
        working = working.replace(rangeMatch[0], ' ');
      } else {
        // Detecta horário único (ex: "19:30", "às 19h30", "18h", "às 9")
        const singleTimeRegex = /\b(?:às|as)?\s*([01]?\d|2[0-3])(?:[:h]([0-5]\d)|h)\b/i;
        const singleMatch = working.match(singleTimeRegex);
        if (singleMatch) {
          startTime = `${String(singleMatch[1]).padStart(2, '0')}:${singleMatch[2] || '00'}`;
          hasExplicitTime = true;
          working = working.replace(singleMatch[0], ' ');
        } else {
          const atHourRegex = /\b(?:às|as)\s+([01]?\d|2[0-3])\b/i;
          const atMatch = working.match(atHourRegex);
          if (atMatch) {
            startTime = `${String(atMatch[1]).padStart(2, '0')}:00`;
            hasExplicitTime = true;
            working = working.replace(atMatch[0], ' ');
          }
        }
      }

      // 2. Detecta dias da semana em português
      const detectedDays = new Set();
      const norm = normalizeText(working);

      if (/\b(todo(s)? (os )?dia(s)?|diariamente|todos dias)\b/.test(norm)) {
        [0, 1, 2, 3, 4, 5, 6].forEach(d => detectedDays.add(d));
      }
      if (/\b(segunda a sexta|seg a sex|dias uteis|dia util)\b/.test(norm)) {
        [1, 2, 3, 4, 5].forEach(d => detectedDays.add(d));
      }
      if (/\b(fim de semana|finais de semana|fds)\b/.test(norm)) {
        [0, 6].forEach(d => detectedDays.add(d));
      }
      if (/\bhoje\b/.test(norm)) {
        detectedDays.add(new Date().getDay());
      }
      if (/\bamanha\b/.test(norm)) {
        detectedDays.add((new Date().getDay() + 1) % 7);
      }

      const dayTokens = [
        { rx: /\b(domingo(s)?|dom)\b/gi, idx: 0 },
        { rx: /\b(segunda(-feira)?(s)?|seg)\b/gi, idx: 1 },
        { rx: /\b(terca(-feira)?(s)?|ter)\b/gi, idx: 2 },
        { rx: /\b(quarta(-feira)?(s)?|qua)\b/gi, idx: 3 },
        { rx: /\b(quinta(-feira)?(s)?|qui)\b/gi, idx: 4 },
        { rx: /\b(sexta(-feira)?(s)?|sex)\b/gi, idx: 5 },
        { rx: /\b(sabado(s)?|sab)\b/gi, idx: 6 }
      ];

      dayTokens.forEach(dt => {
        if (dt.rx.test(normalizeText(working))) {
          detectedDays.add(dt.idx);
        }
      });

      // Remove expressões temporais do título limpo
      working = working
        .replace(/\b(todo(s)? (os )?dia(s)?|diariamente|segunda a sexta|seg a sex|dias uteis|fim de semana|finais de semana|fds|hoje|amanhã|amanha)\b/gi, ' ')
        .replace(/\b(de\s+)?(domingo(s)?|dom|segunda(-feira)?(s)?|seg|terça(-feira)?(s)?|terca(-feira)?(s)?|ter|quarta(-feira)?(s)?|qua|quinta(-feira)?(s)?|qui|sexta(-feira)?(s)?|sex|sábado(s)?|sabado(s)?|sab)\b/gi, ' ')
        .replace(/\s+(e|,|de|na|no|nos|nas)\s*$/gi, ' ')
        .replace(/^\s*(e|,|de|na|no)\s+/gi, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();

      const cleanTitle = (working || original).slice(0, 120);
      const finalTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
      const daysOfWeek = detectedDays.size > 0 ? Array.from(detectedDays).sort((a, b) => a - b) : [1, 2, 3, 4, 5];

      // 3. Infere categoria automaticamente
      const tNorm = normalizeText(finalTitle);
      let category = 'Geral';
      if (/estud|ler|livr|java|python|sql|faculd|aula|curso|prova|ingles/.test(tNorm)) category = 'Estudos';
      else if (/trein|academ|corr|caminh|agua|hidrat|medic|remed|dorm|sono/.test(tNorm)) category = 'Saúde';
      else if (/trabalh|reuni|projet|codigo|deploy|cliente/.test(tNorm)) category = 'Trabalho';

      return {
        title: finalTitle,
        time: startTime,
        endTime,
        hasExplicitTime,
        daysOfWeek,
        category
      };
    }

    function previewNaturalLanguageRoutine(val) {
      const box = document.getElementById('nl-quick-preview');
      if (!box) return;
      const parsed = parseNaturalLanguageRoutine(val);
      if (!parsed) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
      }

      const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
      const daysLabel = parsed.daysOfWeek.length === 7
        ? 'Todos os dias'
        : parsed.daysOfWeek.map(d => dayNames[d]).join(', ');

      box.classList.remove('hidden');
      box.innerHTML = `
        <span class="text-[#64748B] font-semibold">Prévia:</span>
        <span class="px-2 py-0.5 rounded-md bg-[#1A1D24] border border-[#2A2F3A] text-[#F8FAFC] font-bold">${escapeHtml(parsed.title)}</span>
        <span class="px-2 py-0.5 rounded-md bg-[#10B981]/15 border border-[#10B981]/30 text-[#34D399] font-mono font-bold">⏰ ${escapeHtml(parsed.time)}${parsed.endTime ? `–${escapeHtml(parsed.endTime)}` : ''}</span>
        <span class="px-2 py-0.5 rounded-md bg-[#1A1D24] border border-[#2A2F3A] text-[#94A3B8] font-medium">📅 ${escapeHtml(daysLabel)}</span>
        <span class="px-2 py-0.5 rounded-md bg-[#1A1D24] border border-[#2A2F3A] text-[#94A3B8]">🏷️ ${escapeHtml(parsed.category)}</span>
      `;
    }

    function handleNaturalLanguageQuickAdd(e) {
      e.preventDefault();
      const user = getCurrentUser();
      const input = document.getElementById('nl-quick-input');
      const preview = document.getElementById('nl-quick-preview');
      if (!user || !input) return;

      const parsed = parseNaturalLanguageRoutine(input.value);
      if (!parsed || !parsed.title) return;

      user.routines.push({
        id: 'rot_' + Date.now(),
        title: parsed.title,
        time: parsed.time,
        endTime: parsed.endTime,
        daysOfWeek: parsed.daysOfWeek,
        category: parsed.category
      });
      user.routines.sort((a, b) => a.time.localeCompare(b.time));
      saveCurrentUser(user);

      input.value = '';
      if (preview) {
        preview.classList.add('hidden');
        preview.innerHTML = '';
      }

      renderRoutineManager();
      renderDailyChecklist();
      refreshAnalyticsViews();
      pulseChangeAwareness('toggle-checklist-btn');
      showToast(`"${parsed.title}" criado às ${parsed.time}!`, null, 'success');
    }

    // =========================================================================
    // 11. TREINO ADAPTADO À DOR & MOTOR NUTRICIONAL COM ALÉRGENOS
    // =========================================================================
    function openPersonalModal(ev = null) { openAnimatedModal('personal-modal', ev); }
    function closePersonalModal() { closeAnimatedModal('personal-modal'); }
    function openDietModal(ev = null) { openAnimatedModal('diet-modal', ev); }
    function closeDietModal() { closeAnimatedModal('diet-modal'); }

        function generateWorkoutPlan(e) {
      e.preventDefault();
      const user = getCurrentUser();
      if (!user) return;
      if (!document.getElementById('pt-health-consent').checked) {
        showToast('Confirme o consentimento LGPD para continuar.', null, 'warning');
        return;
      }

      const age = Number(document.getElementById('pt-age').value);
      const weight = Number(document.getElementById('pt-weight').value);
      const height = Number(document.getElementById('pt-height').value);
      const days = Number(document.getElementById('pt-days').value);
      const goal = document.getElementById('pt-goal').value;
      const surgery = document.getElementById('pt-surgery').value.trim();
      const pain = document.getElementById('pt-pain').value.trim();
      const bp = document.getElementById('pt-bp').value;
      const diabetes = document.getElementById('pt-diabetes').value;
      const pregnant = document.getElementById('pt-pregnant').value;
      const priority = document.getElementById('pt-priority').value.trim() || 'Equilíbrio geral';

      const bmi = height > 0 ? +(weight / Math.pow(height / 100, 2)).toFixed(1) : 0;

      // TRAVAS DE SEGURANÇA CLÍNICA (BLOQUEIO REAL)
      const hardBlocks = [];
      if (age < 18) hardBlocks.push('Menor de 18 anos: por segurança, o Nexus não gera fichas de treino para menores. Procure orientação presencial com profissional de Educação Física (CREF) e responsável.');
      if (pregnant === 'Sim') hardBlocks.push('Gestante: treinos durante a gestação exigem avaliação obstétrica e acompanhamento presencial individualizado.');
      if (bmi > 0 && bmi < 18.5) hardBlocks.push(`IMC baixo (${bmi} kg/m²): não geramos rotina de treino sem avaliação médica e nutricional prévia.`);

      if (hardBlocks.length > 0) {
        user.workoutPlan = {
          blocked: true,
          messages: hardBlocks,
          createdAt: new Date().toISOString()
        };
        saveCurrentUser(user);
        closePersonalModal();
        renderSpecialistPlans();
        showToast('Plano bloqueado por critérios de segurança clínica.', null, 'warning');
        return;
      }

      const safetyWarnings = [];
      if (diabetes === 'Sim') safetyWarnings.push('Diabetes: monitore a glicemia antes e após o treino e evite treinar em jejum prolongado.');
      if (bp !== 'Não') safetyWarnings.push(`${bp}: controle a respiração, evite prender o ar (manobra de Valsalva) e reduza cargas máximas.`);

      const painNorm = normalizeText(`${pain} ${surgery}`);
      const hasKneeIssue = /joelh|patel|menisc|ligament|lca/.test(painNorm);
      const hasBackIssue = /lomb|costas|coluna|herni|ciatic/.test(painNorm);
      const hasShoulderIssue = /ombro|manguit|clavic/.test(painNorm);
      const hasWristIssue = /punho|pulso|tendinit|carpo/.test(painNorm);

      const legExercises = hasKneeIssue
        ? ['Cadeira extensora isométrica / amplitude curta (3x12)', 'Elevação pélvica (4x12)', 'Mesa flexora (3x12)', 'Panturrilha sentada (4x15)']
        : ['Agachamento livre ou hack (4x10)', 'Leg Press 45° (4x12)', 'Cadeira flexora (3x12)', 'Panturrilha em pé (4x15)'];

      const pushExercises = hasShoulderIssue
        ? ['Supino com halteres pegada neutra (4x10)', 'Crucifixo na máquina (3x12)', 'Tríceps corda (3x12)']
        : ['Supino reto (4x10)', 'Desenvolvimento halteres (3x10)', 'Elevação lateral (3x15)', 'Tríceps pulley (3x12)'];

      const pullExercises = hasBackIssue
        ? ['Puxada alta frontal (4x10)', 'Remada baixa apoiada no peito (4x10)', 'Rosca alternada sentado (3x12)']
        : ['Barra fixa ou puxada alta (4x10)', 'Remada curvada (4x10)', 'Face pull (3x15)', 'Rosca direta (3x12)'];

      const split = [
        { day: 'Treino A — Empurrar (Peito, Ombro, Tríceps)', exercises: pushExercises },
        { day: 'Treino B — Puxar (Costas, Bíceps)', exercises: pullExercises },
        { day: 'Treino C — Inferiores (Pernas & Glúteos)', exercises: legExercises }
      ];
      if (days >= 4) {
        split.push({ day: 'Treino D — Core & Prioridade (' + priority + ')', exercises: ['Prancha isométrica (3x40s)', 'Abdominal supra controlado (3x15)', 'Cardio moderado (20–30 min)'] });
      }

      const measures = {
        date: getLocalDateISO(),
        weight,
        height,
        torax: Number(document.getElementById('m-torax').value) || null,
        abdomen: Number(document.getElementById('m-abdomen').value) || null,
        cintura: Number(document.getElementById('m-cintura').value) || null,
        quadril: Number(document.getElementById('m-quadril').value) || null,
        bracoE: Number(document.getElementById('m-braco-e').value) || null,
        bracoD: Number(document.getElementById('m-braco-d').value) || null,
        coxaD: Number(document.getElementById('m-coxa-d').value) || null,
        coxaE: Number(document.getElementById('m-coxa-e').value) || null,
        pantE: Number(document.getElementById('m-pant-e').value) || null,
        pantD: Number(document.getElementById('m-pant-d').value) || null
      };

      user.workoutPlan = {
        blocked: false,
        goal,
        days,
        priority,
        bmi,
        conditions: { bp, diabetes, pain, surgery },
        safetyWarnings,
        adaptations: [
          hasKneeIssue ? 'Adaptação para Joelho: substituídos agachamentos/leg press de alta compressão.' : null,
          hasBackIssue ? 'Adaptação para Lombar: substituída remada curvada por apoio no peito.' : null,
          hasShoulderIssue ? 'Adaptação para Ombro: pegada neutra priorizada no supino.' : null,
          hasWristIssue ? 'Adaptação para Punho: use pegada neutra e evite hiperextensão.' : null
        ].filter(Boolean),
        split,
        createdAt: new Date().toISOString()
      };
      user.measurementsHistory.push(measures);
      saveCurrentUser(user);
      closePersonalModal();
      renderSpecialistPlans();
      refreshAnalyticsViews();
      showToast('Sugestão de treino gerada com filtros de segurança!', null, 'success');
    }

    function generateDietPlan(e) {
      e.preventDefault();
      const user = getCurrentUser();
      if (!user) return;
      if (!document.getElementById('nt-health-consent').checked) {
        showToast('Confirme o consentimento LGPD para continuar.', null, 'warning');
        return;
      }

      const age = Number(document.getElementById('nt-age').value);
      const sex = document.getElementById('nt-sex').value;
      const weight = Number(document.getElementById('nt-weight').value);
      const height = Number(document.getElementById('nt-height').value);
      const goal = document.getElementById('nt-goal').value;
      const mealsCount = Number(document.getElementById('nt-meals-count').value);
      const freq = document.getElementById('nt-ex-freq').value;
      const pregnant = document.getElementById('nt-pregnant').value;
      const edHistory = document.getElementById('nt-ed-history').value;
      const freeAllergy = document.getElementById('nt-allergy').value.trim();
      const existingPref = document.getElementById('nt-existing').value.trim();
      const blockedAllergens = Array.from(document.querySelectorAll('#nt-structured-allergens input:checked')).map(cb => cb.value);

      const bmi = height > 0 ? +(weight / Math.pow(height / 100, 2)).toFixed(1) : 0;

      // TRAVAS DE SEGURANÇA NUTRICIONAL (BLOQUEIO REAL)
      const dietBlocks = [];
      if (edHistory === 'Sim') dietBlocks.push('Histórico de transtorno alimentar: por cuidado com sua saúde, o Nexus bloqueia metas calóricas e cardápios automatizados. Procure acompanhamento com nutricionista e psicólogo(a).');
      if (age < 18) dietBlocks.push('Menor de 18 anos: planos alimentares na adolescência exigem acompanhamento presencial de nutricionista (CRN) e pediatra.');
      if (pregnant === 'Sim') dietBlocks.push('Gestante ou Lactante: necessidades nutricionais nesta fase exigem prescrição individualizada de nutricionista/obstetra.');
      if (bmi > 0 && bmi < 18.5) dietBlocks.push(`IMC baixo (${bmi} kg/m²): não geramos cardápio automatizado em quadro de baixo peso. Procure avaliação profissional.`);

      if (dietBlocks.length > 0) {
        user.dietData = {
          warningOnly: true,
          message: dietBlocks.join(' '),
          createdAt: new Date().toISOString()
        };
        saveCurrentUser(user);
        closeDietModal();
        renderSpecialistPlans();
        showToast('Plano alimentar bloqueado por segurança clínica.', null, 'warning');
        return;
      }

      const bmr = sex === 'Masculino'
        ? (10 * weight + 6.25 * height - 5 * age + 5)
        : (10 * weight + 6.25 * height - 5 * age - 161);

      const factor = freq.includes('6x') ? 1.725 : freq.includes('4 a 5') ? 1.55 : freq.includes('2 a 3') ? 1.375 : 1.2;
      let targetKcal = Math.round(bmr * factor);
      if (goal.includes('Emagrecimento')) targetKcal -= 400;
      else if (goal.includes('Ganho')) targetKcal += 300;
      targetKcal = Math.max(1200, targetKcal);

      const isVegan = /vegano|vegana/.test(normalizeText(existingPref));
      const isVeg = isVegan || /vegetarian/.test(normalizeText(existingPref));
      const freeAllergyNorm = normalizeText(freeAllergy);

      const isBlockedItem = (opt) => {
        if (isVegan && opt.animal) return true;
        if (isVeg && opt.meat) return true;
        if ((opt.tags || []).some(t => blockedAllergens.includes(t))) return true;
        if (freeAllergyNorm && normalizeText(opt.label).includes(freeAllergyNorm)) return true;
        return false;
      };

      const pickFirstSafe = (options) => {
        const found = options.find(opt => !isBlockedItem(opt));
        return found ? found.label : 'Opção segura a definir com nutricionista (múltiplas restrições)';
      };

      const breakfastProtein = pickFirstSafe([
        { label: 'Ovos mexidos (2 un)', animal: true, tags: ['ovo'] },
        { label: 'Iogurte natural / proteico', animal: true, tags: ['leite'] },
        { label: 'Tofu mexido temperado', animal: false, tags: ['soja'] },
        { label: 'Pasta de grão-de-bico (homus)', animal: false, tags: [] }
      ]);

      const breakfastCarb = pickFirstSafe([
        { label: 'Aveia em flocos sem glúten + banana', animal: false, tags: [] },
        { label: 'Tapioca com chia', animal: false, tags: [] },
        { label: 'Pão integral', animal: false, tags: ['gluten'] }
      ]);

      const mainProtein = pickFirstSafe([
        { label: 'Peito de frango grelhado', animal: true, meat: true, tags: [] },
        { label: 'Filé de peixe assado', animal: true, meat: true, tags: ['peixe'] },
        { label: 'Patinho moído magro', animal: true, meat: true, tags: [] },
        { label: 'Lentilha / Grão-de-bico cozido', animal: false, tags: [] }
      ]);

      const snackFat = pickFirstSafe([
        { label: 'Semente de abóbora / girassol', animal: false, tags: [] },
        { label: 'Abacate amassado', animal: false, tags: [] },
        { label: 'Mix de castanhas', animal: false, tags: ['castanhas'] },
        { label: 'Pasta de amendoim integral', animal: false, tags: ['amendoim'] }
      ]);

      const kcalPerMeal = Math.round(targetKcal / mealsCount);
      const meals = [
        { name: 'Café da Manhã', kcal: kcalPerMeal, items: `${breakfastProtein} + ${breakfastCarb}` },
        { name: 'Almoço', kcal: kcalPerMeal, items: `${mainProtein} + Arroz e Feijão + Salada verde e azeite` },
        { name: 'Jantar', kcal: kcalPerMeal, items: `${mainProtein} + Tubérculo (batata-doce ou mandioca) + Legumes` }
      ];
      if (mealsCount >= 4) meals.splice(2, 0, { name: 'Lanche da Tarde', kcal: kcalPerMeal, items: `Fruta da estação + ${snackFat}` });
      if (mealsCount >= 5) meals.splice(1, 0, { name: 'Colação (Manhã)', kcal: kcalPerMeal, items: `Fruta fresca + ${breakfastCarb}` });
      if (mealsCount >= 6) meals.push({ name: 'Ceia', kcal: kcalPerMeal, items: `Chá calmante sem açúcar + ${breakfastProtein}` });

      user.dietData = {
        warningOnly: false,
        goal,
        bmi,
        targetKcal,
        blockedAllergens,
        freeAllergy,
        meals,
        createdAt: new Date().toISOString()
      };
      saveCurrentUser(user);
      closeDietModal();
      renderSpecialistPlans();
      showToast(`Sugestão alimentar (~${targetKcal} kcal/dia) gerada com bloqueio de alérgenos!`, null, 'success');
    }

    function renderSpecialistPlans() {
      const user = getCurrentUser();
      const box = document.getElementById('specialist-plans-container');
      if (!user || !box) return;
      let html = '';

            if (user.workoutPlan) {
        const wp = user.workoutPlan;
        if (wp.blocked) {
          html += `
            <div class="ux-common-region p-5 border-amber-400 bg-amber-50 text-amber-950 text-xs space-y-2">
              <p class="font-bold">⚠️ Treino não gerado por segurança clínica</p>
              ${wp.messages.map(m => `<p>• ${escapeHtml(m)}</p>`).join('')}
              <button type="button" onclick="deleteWorkoutPlan()" class="underline font-semibold">Remover aviso</button>
            </div>
          `;
        } else {
          html += `
            <div class="ux-common-region p-5 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-sm font-bold text-emerald-700">🏋️ Sugestão de Treino (${escapeHtml(wp.goal)} • ${wp.days}x/sem)</h3>
                <button type="button" onclick="deleteWorkoutPlan()" class="text-xs text-red-600 hover:underline">Remover</button>
              </div>
              ${wp.safetyWarnings?.length ? `<div class="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">${wp.safetyWarnings.map(w => `<p>• ${escapeHtml(w)}</p>`).join('')}</div>` : ''}
              ${wp.adaptations?.length ? `<div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-1">${wp.adaptations.map(a => `<p>✓ ${escapeHtml(a)}</p>`).join('')}</div>` : ''}
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                ${wp.split.map(s => `
                  <div class="p-3 rounded-2xl border space-y-1.5" style="background-color: var(--bg-input); border-color: var(--border-color);">
                    <p class="font-bold">${escapeHtml(s.day)}</p>
                    <ul class="space-y-1 opacity-90">${s.exercises.map(ex => `<li>• ${escapeHtml(ex)}</li>`).join('')}</ul>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }
      }

      if (user.dietData) {
        const dd = user.dietData;
        if (dd.warningOnly) {
          html += `
            <div class="ux-common-region p-5 border-amber-400 bg-amber-50 text-amber-950 text-xs space-y-2">
              <p class="font-bold">⚠️ Orientação de Segurança Nutricional</p>
              <p>${escapeHtml(dd.message)}</p>
              <button type="button" onclick="deleteDietPlan()" class="underline font-semibold">Remover aviso</button>
            </div>
          `;
        } else {
          html += `
            <div class="ux-common-region p-5 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 class="text-sm font-bold text-amber-700">🥗 Sugestão Nutricional (~${dd.targetKcal} kcal/dia)</h3>
                  <p class="text-[11px] opacity-75">${escapeHtml(dd.goal)}${dd.blockedAllergens?.length ? ` • Bloqueados: ${dd.blockedAllergens.join(', ')}` : ''}</p>
                </div>
                <button type="button" onclick="deleteDietPlan()" class="text-xs text-red-600 hover:underline">Remover</button>
              </div>
              ${dd.pregnantNotice ? `<p class="text-xs p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950">${escapeHtml(dd.pregnantNotice)}</p>` : ''}
              <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                ${dd.meals.map(m => `
                  <div class="p-3 rounded-2xl border space-y-1" style="background-color: var(--bg-input); border-color: var(--border-color);">
                    <div class="flex items-center justify-between font-bold">
                      <span>${escapeHtml(m.name)}</span>
                      <span class="text-amber-700">~${m.kcal} kcal</span>
                    </div>
                    <p class="opacity-85">${escapeHtml(m.items)}</p>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }
      }

      box.innerHTML = html;
    }

    function deleteWorkoutPlan() {
      const user = getCurrentUser();
      if (!user) return;
      user.workoutPlan = null;
      saveCurrentUser(user);
      renderSpecialistPlans();
      showToast('Sugestão de treino removida.', null, 'info');
    }

    function deleteDietPlan() {
      const user = getCurrentUser();
      if (!user) return;
      user.dietData = null;
      saveCurrentUser(user);
      renderSpecialistPlans();
      showToast('Sugestão nutricional removida.', null, 'info');
    }
   
    function setReportPeriod(periodValue) {
      const selectEl = document.getElementById('report-period-select');
      if (selectEl) selectEl.value = String(periodValue);

      document.querySelectorAll('.report-period-btn').forEach(btn => {
        const isSelected = btn.dataset.period === String(periodValue);
        btn.className = isSelected
          ? 'report-period-btn min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#10B981] text-[#0F1115] text-xs font-bold transition'
          : 'report-period-btn min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-[#94A3B8] hover:text-[#F8FAFC] text-xs font-semibold transition';
      });

      refreshAnalyticsViews();
    }

    function refreshAnalyticsViews() {
      const user = getCurrentUser();
      if (!user) return;
         renderDeferredAndReviewsReport();

      const todayStats = getCompletionStatsForDate(user, activeDateStr);
      const logDates = Object.keys(user.logs).sort();
      let sumPct = 0;
      let validDays = 0;
      let bestPct = -1;
      let bestDate = '';

      logDates.forEach(d => {
        const st = getCompletionStatsForDate(user, d);
        if (st.total > 0 && st.done > 0) {
          sumPct += st.pct;
          validDays++;
          if (st.pct > bestPct) {
            bestPct = st.pct;
            bestDate = d;
          }
        }
      });

      const avgPct = validDays ? Math.round(sumPct / validDays) : 0;

          // Calcula streak consecutivo até hoje (respeitando Escudos de Sequência)
      const freezeDates = new Set(Array.isArray(user.streakFreezeDates) ? user.streakFreezeDates : []);
      let streak = 0;
      const cursor = parseLocalDate(getLocalDateISO());
      for (let i = 0; i < 365; i++) {
        const iso = getLocalDateISO(cursor);
        const st = getCompletionStatsForDate(user, iso);
        if ((st.total > 0 && st.done > 0) || freezeDates.has(iso)) {
          streak++;
        } else if (i > 0) {
          break;
        }
        cursor.setDate(cursor.getDate() - 1);
      }

      document.getElementById('kpi-today').textContent = `${todayStats.pct}%`;
      document.getElementById('kpi-week').textContent = `${avgPct}%`;
      document.getElementById('kpi-days').textContent = String(validDays);
      document.getElementById('kpi-streak').textContent = `${streak} ${streak === 1 ? 'dia' : 'dias'}`;
      document.getElementById('kpi-best-day').textContent = bestPct >= 0 ? `${bestPct}%` : '—';
      document.getElementById('kpi-best-date').textContent = bestDate ? formatDisplayDate(bestDate) : 'Nenhum registro';

      const chartBox = document.getElementById('painel-empty-or-chart');
      if (chartBox) {
        if (!validDays) {
          chartBox.innerHTML = `<div class="text-center py-6 space-y-2"><p class="text-sm font-bold">Seu painel está pronto e começa em 0%</p><p class="text-xs" style="color: var(--text-secondary);">Marque pelo menos 1 hábito no checklist de hoje para gerar seu primeiro gráfico real de evolução.</p></div>`;
        } else {
          const last7 = [];
          const d = parseLocalDate(activeDateStr);
          for (let i = 6; i >= 0; i--) {
            const c = new Date(d);
            c.setDate(d.getDate() - i);
            const iso = getLocalDateISO(c);
            const st = getCompletionStatsForDate(user, iso);
            last7.push({ label: WEEKDAY_SHORT[c.getDay()], date: formatDisplayDate(iso).slice(0, 5), pct: st.pct });
          }
          chartBox.innerHTML = `
            <h3 class="text-sm font-bold mb-4">Evolução nos últimos 7 dias</h3>
            <div class="grid grid-cols-7 gap-2 items-end h-40">
              ${last7.map(item => `
                <div class="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span class="text-[11px] font-bold text-violet-600">${item.pct}%</span>
                  <div class="w-full max-w-[36px] rounded-t-xl bg-violet-600/90 transition-all" style="height: ${Math.max(4, item.pct)}%;"></div>
                  <span class="text-[10px] font-semibold opacity-75">${item.label}</span>
                  <span class="text-[10px] opacity-55">${item.date}</span>
                </div>
              `).join('')}
            </div>
          `;
        }
      }

      const physBox = document.getElementById('painel-physical-charts');
      if (physBox) {
        const hist = user.measurementsHistory || [];
        if (hist.length > 0) {
          const latest = hist[hist.length - 1];
          physBox.innerHTML = `
            <div class="ux-common-region p-5 space-y-2 text-xs">
              <p class="font-bold text-sm">📏 Últimas Medidas (${formatDisplayDate(latest.date)})</p>
              <p>Peso: <strong>${latest.weight} kg</strong> • Altura: <strong>${latest.height} cm</strong></p>
              ${latest.cintura ? `<p>Cintura: ${latest.cintura} cm ${latest.quadril ? `• Quadril: ${latest.quadril} cm` : ''}</p>` : ''}
            </div>
            <div class="ux-common-region p-5 space-y-2 text-xs">
              <p class="font-bold text-sm">📈 Registros Físicos Salvos</p>
              <p>Total de avaliações registradas: <strong>${hist.length}</strong></p>
              <p class="opacity-75">Adicione novas medidas pelo botão "Treino & Cargas" na Agenda de Rotina.</p>
            </div>
          `;
        } else {
          physBox.innerHTML = '';
        }
      }

      const relBox = document.getElementById('relatorios-container');
      const periodVal = document.getElementById('report-period-select')?.value || '7';
      if (relBox) {
        if (!user.routines.length) {
          relBox.innerHTML = `<p class="text-xs text-center py-6" style="color: var(--text-secondary);">Cadastre hábitos na Agenda de Rotina para gerar relatórios analíticos.</p>`;
        } else {
          const daysLimit = periodVal === 'all' ? 365 : Number(periodVal);
          const datesToScan = [];
          const ref = parseLocalDate(activeDateStr);
          for (let i = 0; i < daysLimit; i++) {
            const c = new Date(ref);
            c.setDate(ref.getDate() - i);
            datesToScan.push(getLocalDateISO(c));
          }

          relBox.innerHTML = `
            <h3 class="text-sm font-bold mb-4">Taxa individual por hábito (${periodVal === 'all' ? 'Histórico completo' : `Últimos ${periodVal} dias`})</h3>
            <div class="space-y-3">
              ${user.routines.map(r => {
                let scheduledCount = 0;
                let doneCount = 0;
                datesToScan.forEach(iso => {
                  const wd = getWeekdayIndex(iso);
                  if ((r.daysOfWeek || [0,1,2,3,4,5,6]).includes(wd)) {
                    scheduledCount++;
                    if (user.logs[iso] && user.logs[iso][r.id]) doneCount++;
                  }
                });
                const rate = scheduledCount ? Math.round((doneCount / scheduledCount) * 100) : 0;
                return `
                  <div class="space-y-1 text-xs">
                    <div class="flex items-center justify-between font-semibold">
                      <span>${escapeHtml(r.title)} (${escapeHtml(r.time)})</span>
                      <span class="text-violet-600">${rate}% (${doneCount}/${scheduledCount})</span>
                    </div>
                    <div class="w-full h-2.5 rounded-full overflow-hidden" style="background-color: var(--bg-input);">
                      <div class="h-full bg-violet-600 rounded-full transition-all" style="width: ${rate}%;"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `;
        }
      }
      renderConsistencyHeatmapAndShield(user);
         renderReportsAndInsightsView(user);
    }

        // =========================================================================
    // MOTOR COMPLETO DE RELATÓRIOS E INSIGHTS (COMPARAÇÃO REAL DE PERÍODOS)
    // =========================================================================
    let reportsCompareMode = 'previous'; // 'previous' | 'none'

    function buildPeriodMetrics(user, endIso, daysCount) {
      const endDate = parseLocalDate(endIso);
      const dailyPoints = [];
      let totalDone = 0;
      let totalScheduled = 0;
      let bestDay = { label: '—', done: 0, pct: -1 };

      for (let i = daysCount - 1; i >= 0; i--) {
        const d = new Date(endDate);
        d.setDate(endDate.getDate() - i);
        const iso = getLocalDateISO(d);
        const st = getCompletionStatsForDate(user, iso);
        totalDone += st.done;
        totalScheduled += st.total;

        const wdName = WEEKDAY_NAMES[d.getDay()];
        const wdShort = WEEKDAY_SHORT[d.getDay()];
        const dateShort = formatDisplayDate(iso).slice(0, 5);

        if (st.done > bestDay.done || (st.done === bestDay.done && st.pct > bestDay.pct && st.total > 0)) {
          bestDay = { label: wdName, done: st.done, pct: st.pct };
        }

        dailyPoints.push({
          iso,
          wdShort,
          wdName,
          dateShort,
          done: st.done,
          total: st.total,
          pct: st.pct
        });
      }

      const startIso = dailyPoints[0]?.iso || endIso;
      const deferredInPeriod = (user.deferredLogs || []).filter(log => {
        const refDate = (log.fromDate || (log.movedAt || '').slice(0, 10));
        return refDate >= startIso && refDate <= endIso;
      });

      const completionRate = totalScheduled > 0 ? Math.round((totalDone / totalScheduled) * 100) : 0;

      return {
        startIso,
        endIso,
        daysCount,
        dailyPoints,
        totalDone,
        totalScheduled,
        completionRate,
        deferredCount: deferredInPeriod.length,
        deferredList: deferredInPeriod,
        bestDay
      };
    }

    function formatDeltaBadge(currVal, prevVal, invertGood = false, isPctPoints = false) {
      if (prevVal === 0 && currVal === 0) {
        return { text: '0%', cls: 'bg-[#1A1D24] text-[#94A3B8] border-[#2A2F3A]' };
      }
      let diff = 0;
      let label = '';
      if (isPctPoints) {
        diff = currVal - prevVal;
        label = `${diff > 0 ? '+' : ''}${diff}%`;
      } else if (prevVal === 0) {
        diff = currVal > 0 ? 100 : 0;
        label = `+${currVal}`;
      } else {
        diff = Math.round(((currVal - prevVal) / prevVal) * 100);
        label = `${diff > 0 ? '+' : ''}${diff}%`;
      }

      const isPositiveOutcome = invertGood ? diff < 0 : diff > 0;
      const isNegativeOutcome = invertGood ? diff > 0 : diff < 0;

      if (isPositiveOutcome) {
        return { text: label, cls: 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/30' };
      }
      if (isNegativeOutcome) {
        return { text: label, cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
      }
      return { text: label, cls: 'bg-[#1A1D24] text-[#94A3B8] border-[#2A2F3A]' };
    }

    function buildSvgComparisonLineChart(currPoints, prevPoints, showPrev) {
      const width = 620;
      const height = 185;
      const padLeft = 30;
      const padRight = 16;
      const padTop = 18;
      const padBottom = 28;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      const sampleList = (arr) => {
        if (arr.length <= 10) return arr;
        const step = Math.ceil(arr.length / 8);
        return arr.filter((_, idx) => idx % step === 0 || idx === arr.length - 1);
      };

      const cPts = sampleList(currPoints);
      const pPts = sampleList(prevPoints);
      const maxVal = Math.max(4, ...cPts.map(p => p.done), ...(showPrev ? pPts.map(p => p.done) : [0]));

      const mapCoords = (pts) => pts.map((pt, idx) => {
        const x = padLeft + (pts.length === 1 ? plotW / 2 : (idx / (pts.length - 1)) * plotW);
        const y = padTop + plotH - (pt.done / maxVal) * plotH;
        return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), pt };
      });

      const buildSmoothPath = (coords) => {
        if (!coords.length) return '';
        if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
        let d = `M ${coords[0].x} ${coords[0].y}`;
        for (let i = 0; i < coords.length - 1; i++) {
          const p0 = coords[i];
          const p1 = coords[i + 1];
          const cx = ((p0.x + p1.x) / 2).toFixed(1);
          d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
        }
        return d;
      };

      const currCoords = mapCoords(cPts);
      const prevCoords = showPrev ? mapCoords(pPts) : [];
      const currPath = buildSmoothPath(currCoords);
      const prevPath = buildSmoothPath(prevCoords);

      const areaPath = currCoords.length > 1
        ? `${currPath} L ${currCoords[currCoords.length - 1].x} ${padTop + plotH} L ${currCoords[0].x} ${padTop + plotH} Z`
        : '';

      const ySteps = [0, Math.round(maxVal / 2), maxVal];
      const gridLines = ySteps.map(val => {
        const y = (padTop + plotH - (val / maxVal) * plotH).toFixed(1);
        return `
          <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#2A2F3A" stroke-dasharray="3 3" stroke-width="1" />
          <text x="${padLeft - 8}" y="${Number(y) + 3}" fill="#64748B" font-size="10" text-anchor="end" font-family="monospace">${val}</text>
        `;
      }).join('');

      const xLabels = currCoords.map(c => `
        <text x="${c.x}" y="${height - 6}" fill="#94A3B8" font-size="10" text-anchor="middle">${cPts.length <= 7 ? c.pt.wdShort : c.pt.dateShort}</text>
      `).join('');

      const dotsHtml = currCoords.map(c => `
        <circle cx="${c.x}" cy="${c.y}" r="3.5" fill="#10B981" stroke="#14171D" stroke-width="1.5">
          <title>${c.pt.wdName} (${c.pt.dateShort}): ${c.pt.done}/${c.pt.total} concluídas (${c.pt.pct}%)</title>
        </circle>
      `).join('');

      return `
        <svg viewBox="0 0 ${width} ${height}" class="w-full h-44 overflow-visible">
          <defs>
            <linearGradient id="nexusReportAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#10B981" stop-opacity="0.28" />
              <stop offset="100%" stop-color="#10B981" stop-opacity="0.0" />
            </linearGradient>
          </defs>
          ${gridLines}
          ${areaPath ? `<path d="${areaPath}" fill="url(#nexusReportAreaGrad)" />` : ''}
          ${prevPath ? `<path d="${prevPath}" fill="none" stroke="#64748B" stroke-width="2" stroke-dasharray="4 4" />` : ''}
          ${currPath ? `<path d="${currPath}" fill="none" stroke="#10B981" stroke-width="2.5" />` : ''}
          ${dotsHtml}
          ${xLabels}
        </svg>
      `;
    }

    function renderReportsAndInsightsView(user) {
      const root = document.getElementById('reports-insights-root');
      if (!user || !root) return;

      const selectedPeriod = document.getElementById('report-period-select')?.value || '7';
      const daysLimit = selectedPeriod === 'all' ? 30 : Number(selectedPeriod);
      const currEndIso = activeDateStr || getLocalDateISO();

      const prevEndDate = parseLocalDate(currEndIso);
      prevEndDate.setDate(prevEndDate.getDate() - daysLimit);
      const prevEndIso = getLocalDateISO(prevEndDate);

      const curr = buildPeriodMetrics(user, currEndIso, daysLimit);
      const prev = buildPeriodMetrics(user, prevEndIso, daysLimit);

      const routines = Array.isArray(user.routines) ? user.routines : [];

      // Análise individual por hábito (Atual vs Anterior)
      const habitRows = routines.map(r => {
        const calcHabitRate = (pts) => {
          let sched = 0;
          let done = 0;
          pts.forEach(p => {
            const wd = getWeekdayIndex(p.iso);
            if ((r.daysOfWeek || [0, 1, 2, 3, 4, 5, 6]).includes(wd)) {
              sched++;
              if (user.logs?.[p.iso]?.[r.id]) done++;
            }
          });
          return { sched, done, rate: sched > 0 ? Math.round((done / sched) * 100) : 0 };
        };

        const cStat = calcHabitRate(curr.dailyPoints);
        const pStat = calcHabitRate(prev.dailyPoints);
        const diff = cStat.rate - pStat.rate;

        let trendLabel = 'Estável';
        let trendCls = 'bg-[#1A1D24] text-[#94A3B8] border-[#2A2F3A]';
        let barColor = 'bg-[#10B981]';

        if (pStat.done === 0 && cStat.done > 0) {
          trendLabel = 'Melhorando';
          trendCls = 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/30';
        } else if (diff >= 10) {
          trendLabel = 'Melhorando';
          trendCls = 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/30';
        } else if (pStat.done > 0 && diff <= -10) {
          trendLabel = 'Em queda';
          trendCls = 'bg-amber-500/15 text-amber-300 border-amber-500/30';
          barColor = 'bg-amber-400';
        }

        return {
          title: r.title,
          time: r.time,
          rate: cStat.rate,
          done: cStat.done,
          sched: cStat.sched,
          trendLabel,
          trendCls,
          barColor
        };
      });

      const consistentHabitsCount = habitRows.filter(h => h.sched > 0 && h.rate >= 70).length;
      const activeHabitsWithSched = habitRows.filter(h => h.sched > 0).length;
      const habitsRatioText = activeHabitsWithSched > 0 ? `${consistentHabitsCount}/${activeHabitsWithSched}` : `0/${routines.length}`;

      // Padrões de Atividades Adiadas
      const deferredByWeekday = {};
      const deferredByTitle = {};
      const deferredByPeriodOfDay = { 'Manhã (até 12h)': 0, 'Tarde (12h–18h)': 0, 'Noite (após 18h)': 0 };

      curr.deferredList.forEach(d => {
        const wd = d.fromDate ? WEEKDAY_NAMES[getWeekdayIndex(d.fromDate)] : 'Não informado';
        deferredByWeekday[wd] = (deferredByWeekday[wd] || 0) + 1;
        deferredByTitle[d.title] = (deferredByTitle[d.title] || 0) + 1;

        const hr = Number((d.time || '12:00').split(':')[0]);
        if (hr < 12) deferredByPeriodOfDay['Manhã (até 12h)']++;
        else if (hr < 18) deferredByPeriodOfDay['Tarde (12h–18h)']++;
        else deferredByPeriodOfDay['Noite (após 18h)']++;
      });

      const topCriticalDay = Object.entries(deferredByWeekday).sort((a, b) => b[1] - a[1])[0];
      const topDeferredTask = Object.entries(deferredByTitle).sort((a, b) => b[1] - a[1])[0];
      const topDeferredSlot = Object.entries(deferredByPeriodOfDay).sort((a, b) => b[1] - a[1])[0];

      // Histórico de Energia & Bem-Estar (últimos 7 dias do período)
      const energyDays = curr.dailyPoints.slice(-7);
      const energyScoreMap = { Alto: 5, Médio: 3, Baixo: 1 };
      let energySum = 0;
      let energyCount = 0;
      const energyBars = energyDays.map(pt => {
        const rev = user.dailyReviews?.[pt.iso];
        const level = rev?.energy || null;
        if (level && energyScoreMap[level]) {
          energySum += energyScoreMap[level];
          energyCount++;
        }
        return { label: pt.wdShort, level };
      });
      const avgEnergyNum = energyCount > 0 ? (energySum / energyCount).toFixed(1) : null;
      const avgEnergyLabel = !avgEnergyNum ? 'Sem registros' : Number(avgEnergyNum) >= 4 ? `Alto (${avgEnergyNum}/5)` : Number(avgEnergyNum) >= 2.5 ? `Médio (${avgEnergyNum}/5)` : `Baixo (${avgEnergyNum}/5)`;

      // Insights reais baseados exclusivamente nos dados do usuário
      const insights = [];
      if (curr.totalScheduled === 0) {
        insights.push('Cadastre seus primeiros hábitos na <strong>Agenda de Rotina</strong> e marque suas conclusões diárias para gerar análises comparativas reais.');
      } else {
        if (curr.bestDay.done > 0) {
          insights.push(`Seu melhor desempenho no período foi na <strong>${curr.bestDay.label}</strong>, com <strong>${curr.bestDay.done}</strong> tarefa(s) concluída(s) (${curr.bestDay.pct}%).`);
        }
        if (curr.deferredCount < prev.deferredCount && prev.deferredCount > 0) {
          const redPct = Math.round(((prev.deferredCount - curr.deferredCount) / prev.deferredCount) * 100);
          insights.push(`Houve uma redução de <strong>${redPct}%</strong> nas atividades adiadas em relação ao período anterior.`);
        } else if (curr.deferredCount > 0 && topDeferredSlot && topDeferredSlot[1] > 0) {
          insights.push(`A maioria dos adiamentos ocorreu no turno <strong>${topDeferredSlot[0]}</strong> — considere antecipar tarefas prioritárias.`);
        } else {
          insights.push(`Você manteve <strong>${consistentHabitsCount} de ${activeHabitsWithSched}</strong> hábito(s) com consistência acima de 70% neste intervalo.`);
        }
      }

      const dDone = formatDeltaBadge(curr.totalDone, prev.totalDone, false, false);
      const dRate = formatDeltaBadge(curr.completionRate, prev.completionRate, false, true);
      const dDef = formatDeltaBadge(curr.deferredCount, prev.deferredCount, true, false);
      const showPrevLine = reportsCompareMode === 'previous';

      root.innerHTML = `
        <div class="space-y-5 text-xs text-[#F8FAFC]">
          <!-- 1. Cabeçalho Completo -->
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 class="text-2xl font-bold tracking-tight text-[#F8FAFC]">Relatórios e Insights</h2>
              <p class="text-xs text-[#94A3B8] mt-0.5">Análise histórica, comparação de períodos e padrões de rotina</p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <select id="report-period-select" aria-label="Selecionar período do relatório" onchange="refreshAnalyticsViews()" class="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#14171D] text-xs font-semibold text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer">
                <option value="7" ${selectedPeriod === '7' ? 'selected' : ''}>Últimos 7 dias</option>
                <option value="15" ${selectedPeriod === '15' ? 'selected' : ''}>Últimos 15 dias</option>
                <option value="30" ${selectedPeriod === '30' ? 'selected' : ''}>Últimos 30 dias</option>
                <option value="all" ${selectedPeriod === 'all' ? 'selected' : ''}>Todo o histórico</option>
              </select>

              <select aria-label="Comparar período" onchange="reportsCompareMode=this.value; refreshAnalyticsViews();" class="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#14171D] text-xs font-semibold text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer">
                <option value="previous" ${reportsCompareMode === 'previous' ? 'selected' : ''}>Comparar: Período anterior</option>
                <option value="none" ${reportsCompareMode === 'none' ? 'selected' : ''}>Sem linha comparativa</option>
              </select>

              <button type="button" onclick="copyNaturalWeeklySummary()" class="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 transition">
                <span>📋</span>
                <span>Copiar Resumo</span>
              </button>

              <button type="button" onclick="openPdfShareConsentModal(event)" class="primary-action-btn min-h-[36px] px-4 py-1.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold inline-flex items-center gap-1.5 transition shadow-sm">
                <span>📄</span>
                <span>Exportar PDF</span>
              </button>
            </div>
          </div>

          <!-- 2. Linha de 5 KPIs Principais -->
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex flex-col justify-between gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-medium text-[#94A3B8]">Tarefas Concluídas</span>
                <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${dDone.cls}">${dDone.text}</span>
              </div>
              <div>
                <p class="text-2xl font-extrabold text-[#F8FAFC]">${curr.totalDone}</p>
                <p class="text-[11px] text-[#64748B] mt-0.5">De ${curr.totalScheduled} programadas</p>
              </div>
            </div>

            <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex flex-col justify-between gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-medium text-[#94A3B8]">Taxa de Conclusão</span>
                <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${dRate.cls}">${dRate.text}</span>
              </div>
              <div>
                <p class="text-2xl font-extrabold text-[#F8FAFC]">${curr.completionRate}%</p>
                <p class="text-[11px] text-[#64748B] mt-0.5">Geral do período</p>
              </div>
            </div>

            <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex flex-col justify-between gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-medium text-[#94A3B8]">Atividades Adiadas</span>
                <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold ${dDef.cls}">${dDef.text}</span>
              </div>
              <div>
                <p class="text-2xl font-extrabold text-[#F8FAFC]">${curr.deferredCount}</p>
                <p class="text-[11px] text-[#64748B] mt-0.5">Reagendadas no período</p>
              </div>
            </div>

            <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex flex-col justify-between gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-medium text-[#94A3B8]">Hábitos Mantidos</span>
                <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold bg-[#10B981]/15 text-[#34D399] border-[#10B981]/30">≥ 70%</span>
              </div>
              <div>
                <p class="text-2xl font-extrabold text-[#F8FAFC]">${habitsRatioText}</p>
                <p class="text-[11px] text-[#64748B] mt-0.5">Hábitos consistentes</p>
              </div>
            </div>

            <div class="col-span-2 sm:col-span-1 rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex flex-col justify-between gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-medium text-[#94A3B8]">Melhor Dia</span>
                <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold bg-[#10B981]/15 text-[#34D399] border-[#10B981]/30">Pico real</span>
              </div>
              <div>
                <p class="text-lg font-extrabold text-[#F8FAFC] truncate">${curr.bestDay.done > 0 ? escapeHtml(curr.bestDay.label) : '—'}</p>
                <p class="text-[11px] text-[#64748B] mt-0.5">${curr.bestDay.done > 0 ? `${curr.bestDay.done} tarefa(s) concluída(s)` : 'Sem conclusões ainda'}</p>
              </div>
            </div>
          </div>

          <!-- 3. Evolução Diária (8 cols) + Comparação de Períodos (4 cols) -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div class="lg:col-span-8 rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 class="text-sm font-bold text-[#F8FAFC]">Evolução da Produtividade Diária</h3>
                  <p class="text-[11px] text-[#94A3B8]">Atividades concluídas ao longo do período</p>
                </div>
                <div class="flex items-center gap-4 text-[11px]">
                  <span class="inline-flex items-center gap-1.5 text-[#F8FAFC] font-medium">
                    <span class="w-3 h-0.5 bg-[#10B981] inline-block"></span> Período atual
                  </span>
                  ${showPrevLine ? `
                    <span class="inline-flex items-center gap-1.5 text-[#94A3B8]">
                      <span class="w-3 h-0.5 border-t border-dashed border-[#64748B] inline-block"></span> Período anterior
                    </span>
                  ` : ''}
                </div>
              </div>
              ${buildSvgComparisonLineChart(curr.dailyPoints, prev.dailyPoints, showPrevLine)}
            </div>

            <div class="lg:col-span-4 rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 flex flex-col justify-between">
              <div class="space-y-3">
                <h3 class="text-sm font-bold text-[#F8FAFC]">Comparação de Períodos</h3>
                <table class="w-full text-left border-collapse">
                  <thead>
                    <tr class="border-b border-[#2A2F3A] text-[11px] text-[#64748B]">
                      <th class="py-2 font-medium">Métrica</th>
                      <th class="py-2 text-right font-medium">Ant.</th>
                      <th class="py-2 text-right font-medium">Atual</th>
                      <th class="py-2 text-right font-medium">Var.</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-[#2A2F3A] text-xs">
                    <tr>
                      <td class="py-3 text-[#CBD5E1]">Tarefas concluídas</td>
                      <td class="py-3 text-right font-mono text-[#94A3B8]">${prev.totalDone}</td>
                      <td class="py-3 text-right font-mono font-bold text-[#F8FAFC]">${curr.totalDone}</td>
                      <td class="py-3 text-right font-mono font-bold ${curr.totalDone >= prev.totalDone ? 'text-[#34D399]' : 'text-amber-300'}">${dDone.text}</td>
                    </tr>
                    <tr>
                      <td class="py-3 text-[#CBD5E1]">Atividades adiadas</td>
                      <td class="py-3 text-right font-mono text-[#94A3B8]">${prev.deferredCount}</td>
                      <td class="py-3 text-right font-mono font-bold text-[#F8FAFC]">${curr.deferredCount}</td>
                      <td class="py-3 text-right font-mono font-bold ${curr.deferredCount <= prev.deferredCount ? 'text-[#34D399]' : 'text-amber-300'}">${dDef.text}</td>
                    </tr>
                    <tr>
                      <td class="py-3 text-[#CBD5E1]">Hábitos ativos</td>
                      <td class="py-3 text-right font-mono text-[#94A3B8]">${routines.length}</td>
                      <td class="py-3 text-right font-mono font-bold text-[#F8FAFC]">${routines.length}</td>
                      <td class="py-3 text-right font-mono text-[#94A3B8]">—</td>
                    </tr>
                    <tr>
                      <td class="py-3 text-[#CBD5E1]">Taxa de conclusão</td>
                      <td class="py-3 text-right font-mono text-[#94A3B8]">${prev.completionRate}%</td>
                      <td class="py-3 text-right font-mono font-bold text-[#F8FAFC]">${curr.completionRate}%</td>
                      <td class="py-3 text-right font-mono font-bold ${curr.completionRate >= prev.completionRate ? 'text-[#34D399]' : 'text-amber-300'}">${dRate.text}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- 4. Análise de Hábitos (6 cols) + Análise de Atividades Adiadas (6 cols) -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div class="lg:col-span-6 rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-4">
              <div>
                <h3 class="text-sm font-bold text-[#F8FAFC]">Análise de Hábitos</h3>
                <p class="text-[11px] text-[#94A3B8]">Consistência e tendências por hábito</p>
              </div>

              ${habitRows.length ? `
                <div class="space-y-4">
                  ${habitRows.map(h => `
                    <div class="space-y-1.5">
                      <div class="flex items-center justify-between gap-2">
                        <span class="font-bold text-[#F8FAFC] truncate">${escapeHtml(h.title)} <span class="text-[#64748B] font-mono font-normal">(${escapeHtml(h.time)})</span></span>
                        <span class="px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${h.trendCls}">${h.rate}% • ${h.trendLabel}</span>
                      </div>
                      <div class="w-full h-2 rounded-full bg-[#1A1D24] overflow-hidden">
                        <div class="h-full ${h.barColor} rounded-full transition-all" style="width: ${h.rate}%;"></div>
                      </div>
                    </div>
                  `).join('')}
                </div>
              ` : `
                <p class="text-xs text-[#64748B] py-6 text-center">Nenhum hábito cadastrado na Agenda de Rotina ainda.</p>
              `}
            </div>

            <div class="lg:col-span-6 rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-4">
              <div>
                <h3 class="text-sm font-bold text-[#F8FAFC]">Análise de Atividades Adiadas</h3>
                <p class="text-[11px] text-[#94A3B8]">Padrões de reagendamento de tarefas</p>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div class="rounded-xl border border-[#2A2F3A] bg-[#1A1D24] p-3.5 space-y-1">
                  <p class="text-sm font-extrabold text-[#F8FAFC]">${curr.deferredCount} adiamento${curr.deferredCount === 1 ? '' : 's'}</p>
                  <p class="text-[11px] text-[#94A3B8]">no período analisado</p>
                </div>

                <div class="rounded-xl border border-[#2A2F3A] bg-[#1A1D24] p-3.5 space-y-1">
                  <p class="text-sm font-extrabold text-[#F8FAFC] truncate">${topCriticalDay ? `Dia crítico: ${escapeHtml(topCriticalDay[0])}` : 'Nenhum dia crítico'}</p>
                  <p class="text-[11px] text-[#94A3B8]">${topCriticalDay ? `${topCriticalDay[1]} ocorrência(s)` : 'Sem reagendamentos'}</p>
                </div>

                <div class="rounded-xl border border-[#2A2F3A] bg-[#1A1D24] p-3.5 space-y-1">
                  <span class="text-[10px] text-[#64748B] block">Tarefa mais adiada</span>
                  <div class="flex items-center justify-between gap-2">
                    <p class="text-xs font-bold text-[#F8FAFC] truncate">${topDeferredTask ? escapeHtml(topDeferredTask[0]) : 'Nenhuma tarefa adiada'}</p>
                    ${topDeferredTask ? `<span class="text-[11px] font-mono text-[#34D399] shrink-0">${topDeferredTask[1]}x</span>` : ''}
                  </div>
                </div>

                <div class="rounded-xl border border-[#2A2F3A] bg-[#1A1D24] p-3.5 flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <span class="text-[10px] text-[#64748B] block">Turno com mais adiamentos</span>
                    <p class="text-xs font-bold text-[#F8FAFC] truncate mt-0.5">${curr.deferredCount > 0 && topDeferredSlot ? escapeHtml(topDeferredSlot[0]) : '—'}</p>
                  </div>
                  <div class="text-right shrink-0">
                    <span class="text-xs font-extrabold ${curr.deferredCount <= prev.deferredCount ? 'text-[#34D399]' : 'text-amber-300'} block">${dDef.text}</span>
                    <span class="text-[10px] text-[#64748B]">vs anterior</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 5. Histórico de Energia & Bem-Estar (6 cols) + Insights do Gemini (6 cols) -->
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div class="lg:col-span-6 rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-4">
              <div>
                <h3 class="text-sm font-bold text-[#F8FAFC]">Histórico de Energia & Bem-Estar</h3>
                <p class="text-[11px] text-[#94A3B8]">Nível de energia na Revisão do Dia vs. Produtividade</p>
              </div>

              <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
                <div class="flex items-end gap-2 h-24 px-2 pt-2 border-b border-[#2A2F3A] shrink-0">
                  ${energyBars.map(b => {
                    const hPct = b.level === 'Alto' ? 92 : b.level === 'Médio' ? 60 : b.level === 'Baixo' ? 32 : 16;
                    const barCls = b.level === 'Alto' ? 'bg-[#10B981]' : b.level === 'Médio' ? 'bg-[#10B981]/55' : b.level === 'Baixo' ? 'bg-amber-400/75' : 'bg-[#2A2F3A]';
                    return `
                      <div class="flex flex-col items-center gap-1.5">
                        <div class="w-4 rounded-t-md ${barCls} transition-all" style="height: ${Math.round((hPct / 100) * 64)}px;" title="${b.label}: ${b.level || 'Sem revisão'}"></div>
                        <span class="text-[10px] text-[#94A3B8]">${b.label}</span>
                      </div>
                    `;
                  }).join('')}
                </div>

                <div class="space-y-1.5 flex-1">
                  <span class="inline-block px-2.5 py-1 rounded-lg bg-[#10B981]/15 border border-[#10B981]/30 text-[11px] font-bold text-[#34D399]">
                    Nível médio: ${avgEnergyLabel}
                  </span>
                  <p class="text-[11px] text-[#94A3B8] leading-relaxed">
                    ${energyCount > 0
                      ? `Baseado em ${energyCount} fechamento(s) noturno(s) registrado(s) na Revisão do Dia.`
                      : 'Use o botão "Revisão do Dia" na Agenda de Rotina para registrar seu nível de energia diário.'}
                  </p>
                </div>
              </div>
            </div>

            <div class="lg:col-span-6 rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 flex flex-col justify-between gap-3">
              <div class="space-y-3">
                <div class="flex items-center gap-2">
                  <span class="text-[#10B981] text-sm">✦</span>
                  <h3 class="text-sm font-bold text-[#F8FAFC]">Insights do Nexus</h3>
                  <span class="px-2 py-0.5 rounded-md bg-[#10B981]/15 border border-[#10B981]/30 text-[10px] font-semibold text-[#34D399]">
                    Análise real
                  </span>
                </div>

                <ul class="space-y-2 text-xs text-[#CBD5E1] leading-relaxed">
                  ${insights.map(txt => `
                    <li class="flex items-start gap-2">
                      <span class="text-[#34D399] mt-0.5">•</span>
                      <span>${txt}</span>
                    </li>
                  `).join('')}
                </ul>
              </div>

              <p class="text-[11px] text-[#64748B] pt-2 border-t border-[#2A2F3A]">
                Baseado exclusivamente nos seus registros dos últimos ${daysLimit} dias.
              </p>
            </div>
          </div>
        </div>
      `;
    }

    // =========================================================================
    // HEATMAP DE CONSISTÊNCIA (12 SEMANAS) + ESCUDO DE SEQUÊNCIA (STREAK FREEZE)
    // =========================================================================
    function ensureUserWeeklyStreakShield(user) {
      if (!Array.isArray(user.streakFreezeDates)) user.streakFreezeDates = [];
      if (typeof user.streakFreezeAvailable !== 'number') user.streakFreezeAvailable = 1;

      // Recarrega 1 escudo por semana automaticamente (segunda-feira)
      const now = new Date();
      const day = now.getDay();
      const diffToMonday = (day === 0 ? -6 : 1 - day);
      const monday = new Date(now);
      monday.setDate(now.getDate() + diffToMonday);
      const weekKey = getLocalDateISO(monday);

      if (user.lastFreezeGrantWeek !== weekKey) {
        user.lastFreezeGrantWeek = weekKey;
        user.streakFreezeAvailable = Math.min(2, (user.streakFreezeAvailable || 0) + 1);
        saveCurrentUser(user);
      }
    }

        function activateStreakFreezeForDate(targetIso = null) {
      const user = getCurrentUser();
      if (!user) return;
      ensureUserWeeklyStreakShield(user);

      const iso = targetIso || activeDateStr || getLocalDateISO();
      const idx = user.streakFreezeDates.indexOf(iso);

      // Se o dia já estiver protegido, clicar novamente cancela e devolve o escudo
      if (idx !== -1) {
        user.streakFreezeDates.splice(idx, 1);
        user.streakFreezeAvailable = Math.min(2, (user.streakFreezeAvailable || 0) + 1);
        saveCurrentUser(user);
        refreshAnalyticsViews();
        showToast(`Proteção removida de ${formatDisplayDate(iso)}. Seu escudo foi devolvido!`, null, 'info');
        return;
      }

      if ((user.streakFreezeAvailable || 0) <= 0) {
        showToast('Você não tem escudos disponíveis esta semana. Um novo escudo chega na próxima segunda-feira!', null, 'warning');
        return;
      }

      user.streakFreezeAvailable -= 1;
      user.streakFreezeDates.push(iso);
      saveCurrentUser(user);
      refreshAnalyticsViews();
      showToast(`🛡️ Escudo ativado para ${formatDisplayDate(iso)}! Clique novamente se quiser desfazer.`, null, 'success');
    }

    const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const MONTH_SHORT_PT = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'
];

function getDedicatedMinutesForDate(user, isoStr) {
  const st = getCompletionStatsForDate(user, isoStr);
  if (!st.scheduled || !st.scheduled.length) return 0;
  const dayLog = user.logs?.[isoStr] || {};
  let totalMins = 0;

  st.scheduled.forEach(r => {
    const isDone = Array.isArray(dayLog) ? dayLog.includes(r.id) : Boolean(dayLog[r.id]);
    if (!isDone) return;

    if (r.durationMinutes) {
      totalMins += Number(r.durationMinutes);
    } else if (r.endTime && /^\d{2}:\d{2}$/.test(r.endTime)) {
      const [sh, sm] = r.time.split(':').map(Number);
      const [eh, em] = r.endTime.split(':').map(Number);
      const diff = (eh * 60 + em) - (sh * 60 + sm);
      totalMins += diff > 0 ? diff : 60;
    } else {
      totalMins += 60;
    }
  });

  return totalMins;
}

function formatMinutesCompact(mins) {
  if (!mins || mins <= 0) return '0min';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h${String(m).padStart(2, '0')}`;
  if (h > 0) return `${h}h00`;
  return `${m}min`;
}

function showHeatmapDayTooltip(event, isoStr) {
  const user = getCurrentUser();
  const tip = document.getElementById('heatmap-floating-tooltip');
  if (!user || !tip) return;

  const dateObj = parseLocalDate(isoStr);
  const formattedLong = dateObj.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  const freezeSet = new Set(user.streakFreezeDates || []);
  const shielded = freezeSet.has(isoStr);
  const st = getCompletionStatsForDate(user, isoStr);
  const dedicatedMins = getDedicatedMinutesForDate(user, isoStr);

  if (shielded) {
    tip.innerHTML = `
      <p class="font-bold text-sky-300 border-b border-[#2A2F3A] pb-1">🛡️ ${escapeHtml(formattedLong)}</p>
      <p class="text-[#CBD5E1] text-[11px]">• Dia protegido com Escudo de Sequência.</p>
    `;
  } else if (st.total === 0) {
    tip.innerHTML = `
      <p class="font-bold text-[#F8FAFC] border-b border-[#2A2F3A] pb-1">${escapeHtml(formattedLong)}</p>
      <p class="text-[#94A3B8] text-[11px]">• Dia livre (sem atividades programadas).</p>
    `;
  } else {
    tip.innerHTML = `
      <p class="font-bold text-[#F8FAFC] border-b border-[#2A2F3A] pb-1">${escapeHtml(formattedLong)}</p>
      <ul class="space-y-1 text-[11px] text-[#CBD5E1]">
        <li>• Hábitos concluídos: <strong class="text-[#34D399]">${st.done}/${st.total}</strong></li>
        <li>• Aproveitamento: <strong class="text-[#34D399]">${st.pct}%</strong></li>
        <li>• Tempo dedicado: <strong class="text-[#F8FAFC]">${formatMinutesCompact(dedicatedMins)}</strong></li>
      </ul>
    `;
  }

  tip.classList.remove('hidden');

  const rect = event.currentTarget.getBoundingClientRect();
  const tipWidth = 224;
  const tipHeight = tip.offsetHeight || 96;
  const margin = 10;

  let left = rect.right + 10;
  if (left + tipWidth > window.innerWidth - margin) {
    left = rect.left - tipWidth - 10;
  }
  if (left < margin) {
    left = Math.max(margin, Math.min(window.innerWidth - tipWidth - margin, rect.left + rect.width / 2 - tipWidth / 2));
  }

  let top = rect.top + rect.height / 2 - tipHeight / 2;
  top = Math.max(margin, Math.min(window.innerHeight - tipHeight - margin, top));

  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function hideHeatmapDayTooltip() {
  document.getElementById('heatmap-floating-tooltip')?.classList.add('hidden');
}

function renderConsistencyHeatmapAndShield(user) {
  const gridBox = document.getElementById('painel-consistency-heatmap');
  const countEl = document.getElementById('streak-freeze-count');
  const statusEl = document.getElementById('streak-freeze-status');
  const btnEl = document.getElementById('btn-use-streak-freeze');
  const summaryEl = document.getElementById('heatmap-active-days-summary');
  const periodPill = document.getElementById('heatmap-period-pill');
  if (!user || !gridBox) return;

  ensureUserWeeklyStreakShield(user);
  const freezeSet = new Set(user.streakFreezeDates || []);
  const targetIso = activeDateStr || getLocalDateISO();
  const isTargetProtected = freezeSet.has(targetIso);

  if (countEl) countEl.textContent = String(user.streakFreezeAvailable ?? 1);
  if (statusEl) {
    statusEl.textContent = isTargetProtected
      ? `• ${formatDisplayDate(targetIso).slice(0, 5)} protegido`
      : `• Renova seg.`;
  }
  if (btnEl) {
    if (isTargetProtected) {
      btnEl.disabled = false;
      btnEl.textContent = `Remover escudo (${formatDisplayDate(targetIso).slice(0, 5)})`;
      btnEl.style.opacity = '1';
    } else {
      btnEl.disabled = (user.streakFreezeAvailable || 0) <= 0;
      btnEl.textContent = `Proteger ${formatDisplayDate(targetIso).slice(0, 5)}`;
      btnEl.style.opacity = btnEl.disabled ? '0.55' : '1';
    }
  }

  const today = parseLocalDate(getLocalDateISO());
  const todayIso = getLocalDateISO(today);

  // Calcula dinamicamente os 3 meses móveis: [M-2, M-1, Mês Atual]
  // Ex: Em Dezembro -> Outubro, Novembro, Dezembro. Quando virar Janeiro -> Novembro, Dezembro, Janeiro.
  const monthsToRender = [];
  for (let offset = -2; offset <= 0; offset++) {
    const refDate = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    monthsToRender.push({
      year: refDate.getFullYear(),
      month: refDate.getMonth(),
      name: MONTH_NAMES_PT[refDate.getMonth()],
      shortName: MONTH_SHORT_PT[refDate.getMonth()]
    });
  }

  if (periodPill) {
    const firstM = monthsToRender[0];
    const lastM = monthsToRender[2];
    const yearLabel = firstM.year === lastM.year
      ? `${firstM.shortName} – ${lastM.shortName} ${lastM.year}`
      : `${firstM.shortName}/${String(firstM.year).slice(-2)} – ${lastM.shortName}/${String(lastM.year).slice(-2)}`;
    periodPill.textContent = yearLabel;
  }

  let totalScheduledDays3M = 0;
  let totalActiveDays3M = 0;

  const getCellClasses = (st, shielded, isFuture) => {
    if (isFuture) {
      return 'bg-[#0F1115]/40 border-[#2A2F3A]/40 text-[#475569] cursor-default opacity-45';
    }
    if (shielded) {
      return 'bg-sky-400 border-sky-200 text-slate-950 font-extrabold shadow-sm';
    }
    if (st.total === 0) {
      return 'bg-[#0F1115] border-dashed border-[#2A2F3A] text-[#64748B] font-normal';
    }
    if (st.done === 0) {
      return 'bg-[#14171D] border-[#2A2F3A] text-[#94A3B8] font-medium';
    }
    if (st.pct >= 100) {
      return 'bg-[#10B981] border-[#34D399] text-slate-950 font-extrabold shadow-sm';
    }
    if (st.pct >= 50) {
      return 'bg-[#10B981]/65 border-[#10B981] text-white font-bold';
    }
    return 'bg-[#10B981]/30 border-[#10B981]/55 text-[#E2E8F0] font-semibold';
  };

  gridBox.innerHTML = monthsToRender.map(mObj => {
    const firstDayOfMonth = new Date(mObj.year, mObj.month, 1);
    const daysInMonth = new Date(mObj.year, mObj.month + 1, 0).getDate();

    // Converte getDay() (0=Dom..6=Sáb) para índice Segunda=0 .. Domingo=6
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7;

    let monthScheduledDays = 0;
    let monthActiveDays = 0;
    let cellsHtml = '';

    // Células vazias antes do dia 1 para alinhar exatamente ao dia da semana real
    for (let empty = 0; empty < startOffset; empty++) {
      cellsHtml += `<div class="h-9 rounded-lg"></div>`;
    }

    // Loop exato de 1 até daysInMonth (28, 29, 30 ou 31) sem nunca repetir ou pular dias
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const cellDate = new Date(mObj.year, mObj.month, dayNum);
      const iso = getLocalDateISO(cellDate);
      const isFuture = cellDate > today;
      const st = isFuture ? { done: 0, total: 0, pct: 0 } : getCompletionStatsForDate(user, iso);
      const shielded = freezeSet.has(iso);
      const isToday = iso === todayIso;
      const isSelected = iso === targetIso;

      if (!isFuture) {
        if (st.total > 0 || shielded) {
          monthScheduledDays++;
          totalScheduledDays3M++;
        }
        if ((st.total > 0 && st.done > 0) || shielded) {
          monthActiveDays++;
          totalActiveDays3M++;
        }
      }

      const colorClasses = getCellClasses(st, shielded, isFuture);
      const ringClasses = isSelected
        ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1A1D24]'
        : (isToday ? 'ring-1 ring-[#34D399]' : '');

      if (isFuture) {
        cellsHtml += `
          <div class="h-9 rounded-lg border flex items-center justify-center text-xs ${colorClasses}">
            ${dayNum}
          </div>
        `;
      } else {
        cellsHtml += `
          <button
            type="button"
            onmouseenter="showHeatmapDayTooltip(event, '${iso}')"
            onmouseleave="hideHeatmapDayTooltip()"
            onfocus="showHeatmapDayTooltip(event, '${iso}')"
            onblur="hideHeatmapDayTooltip()"
            onclick="handleDateChange('${iso}')"
            aria-label="${dayNum} de ${mObj.name}: ${shielded ? 'Protegido' : st.total === 0 ? 'Dia livre' : `${st.pct}% concluído`}"
            class="h-9 rounded-lg border flex items-center justify-center text-xs transition-transform hover:scale-105 ${colorClasses} ${ringClasses}"
          >
            ${dayNum}
          </button>
        `;
      }
    }

    const monthPct = monthScheduledDays > 0
      ? Math.round((monthActiveDays / monthScheduledDays) * 100)
      : 0;

    return `
      <div class="rounded-2xl border border-[#2A2F3A] bg-[#1A1D24] p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-sm font-bold text-[#F8FAFC]">${mObj.name}</h4>
          <span class="text-[11px] font-semibold text-[#94A3B8]">
            ${monthScheduledDays > 0 ? `${monthPct}% ativo` : 'Sem registros'}
          </span>
        </div>

        <!-- Cabeçalho fixo Seg a Dom -->
        <div class="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-[#94A3B8]">
          <span>Seg</span>
          <span>Ter</span>
          <span>Qua</span>
          <span>Qui</span>
          <span>Sex</span>
          <span>Sáb</span>
          <span>Dom</span>
        </div>

        <!-- Grade exata dos dias do mês -->
        <div class="grid grid-cols-7 gap-1.5">
          ${cellsHtml}
        </div>
      </div>
    `;
  }).join('');

  // Atualiza o resumo factual no rodapé
  if (summaryEl) {
    if (totalScheduledDays3M === 0) {
      summaryEl.innerHTML = `Nenhum dia com atividades programadas nos últimos 3 meses. Cadastre seus hábitos na <strong class="text-[#34D399]">Agenda de Rotina</strong>.`;
    } else {
      const rate3M = Math.round((totalActiveDays3M / totalScheduledDays3M) * 100);
      const lead = rate3M >= 65 ? 'Sua consistência está evoluindo! ' : '';
      summaryEl.innerHTML = `${lead}Você registrou atividades em <strong class="text-[#34D399]">${totalActiveDays3M} de ${totalScheduledDays3M} dias</strong> programados (${rate3M}%).`;
    }
  }
}

    function copyNaturalWeeklySummary() {
      const user = getCurrentUser();
      if (!user) return;
      const st = getCompletionStatsForDate(user, activeDateStr);
      const summary = `Resumo Nexus (${formatDisplayDate(activeDateStr)})\nUsuário: ${user.name}\nProgresso do dia: ${st.pct}% (${st.done}/${st.total} hábitos concluídos)\nTotal de hábitos ativos: ${user.routines.length}`;
      navigator.clipboard?.writeText(summary).then(() => {
        showToast('Resumo semanal copiado para a área de transferência!', null, 'success');
      }).catch(() => {
        showToast('Não foi possível copiar automaticamente.', null, 'warning');
      });
    }

    function openPdfShareConsentModal(ev = null) {
      openAnimatedModal('pdf-consent-modal', ev);
    }

    function closePdfShareConsentModal() {
      closeAnimatedModal('pdf-consent-modal');
    }

    function confirmAndPrintClinicalPdf(e) {
      e.preventDefault();
      if (!document.getElementById('pdf-lgpd-check').checked) return;
      closePdfShareConsentModal();
      switchMainView('relatorios');
      setTimeout(() => window.print(), 250);
    }

    // =========================================================================
    // 13. CHAT, GOOGLE GEMINI FUNCTION CALLING E GOVERNANÇA DE AÇÕES
    // =========================================================================
    function handleComposerKeydown(e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendMessage(e);
      }
    }

    function sendQuickPrompt(text) {
      const input = document.getElementById('chat-input');
      if (!input) return;
      input.value = text;
      handleSendMessage(new Event('submit'));
    }

    function startNewChat() {
      stopActiveChatGeneration();
      activeConversationId = null;
      pendingAttachment = null;
      renderAttachmentPreview();
      switchMainView('chat');
      renderActiveConversation();
    }

    function openConversation(id) {
      activeConversationId = id;
      switchMainView('chat');
      renderConversationList();
      renderActiveConversation();
    }

        function toggleSidebarNotebook(projectId) {
      if (activeProjectId === projectId) {
        clearActiveProject();
        renderConversationList();
        showToast('Notebook desmarcado (modo livre ativo).', null, 'info');
      } else {
        attachProjectToChat(projectId);
        renderConversationList();
      }
    }

        function renderConversationList() {
      const user = getCurrentUser();
      const convBox = document.getElementById('conversation-list');
      const nbBox = document.getElementById('sidebar-notebooks-list');
      if (!user || !convBox) return;

      const query = normalizeText(document.getElementById('sidebar-search-input')?.value || '').trim();

      // 1. Notebooks com ícone estilo Gemini + menu de 3 pontinhos (⋮)
      if (nbBox) {
        const projects = (user.projects || []).filter(p =>
          !query || normalizeText(p.name).includes(query) || normalizeText(p.instructions).includes(query)
        );

        if (!projects.length) {
          nbBox.innerHTML = query
            ? `<p class="text-[12px] px-3 py-1.5" style="color: var(--text-secondary);">Nenhum notebook encontrado.</p>`
            : '';
        } else {
          nbBox.innerHTML = projects.map(p => {
            const isSelected = activeProjectId === p.id;
            const isMenuOpen = openNotebookMenuId === p.id;

            return `
              <div class="notebook-menu-container relative group flex items-center rounded-full transition ${
                isSelected ? 'bg-white/15 font-semibold' : 'hover:bg-white/[0.07] font-medium'
              }" style="color: var(--text-primary);">
                <button
                  type="button"
                  onclick="toggleSidebarNotebook('${p.id}')"
                  title="${escapeHtml(p.instructions || p.name)}"
                  class="flex-1 min-h-[38px] pl-3 pr-1 py-2 text-[13.5px] leading-snug tracking-[-0.01em] flex items-center gap-3 text-left min-w-0"
                >
                  <svg class="w-[17px] h-[17px] shrink-0 opacity-85" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>
                  </svg>
                  <span class="truncate flex-1">${escapeHtml(p.name)}</span>
                </button>

                <button
                  type="button"
                  onclick="toggleNotebookOptionsMenu(event, '${p.id}')"
                  aria-label="Opções do notebook ${escapeHtml(p.name)}"
                  aria-expanded="${isMenuOpen}"
                  title="Opções"
                  class="w-7 h-7 mr-1.5 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/10 transition shrink-0 ${
                    isMenuOpen || isSelected ? 'opacity-100' : 'sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100'
                  }"
                >
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="12" cy="5" r="1.8"/>
                    <circle cx="12" cy="12" r="1.8"/>
                    <circle cx="12" cy="19" r="1.8"/>
                  </svg>
                </button>

                ${isMenuOpen ? `
                  <div class="absolute right-2 top-9 z-50 w-36 py-1.5 rounded-2xl border shadow-2xl text-[13px]" style="background-color: var(--bg-card); border-color: var(--border-color); color: var(--text-primary);">
                    <button
                      type="button"
                      onclick="renameProjectPrompt(event, '${p.id}')"
                      class="w-full px-3.5 py-2 text-left flex items-center gap-2.5 hover:bg-white/[0.08] transition"
                    >
                      <span class="text-xs">✏️</span>
                      <span>Renomear</span>
                    </button>
                    <button
                      type="button"
                      onclick="confirmDeleteProjectFromSidebar(event, '${p.id}')"
                      class="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-red-400 hover:bg-red-500/10 transition"
                    >
                      <span class="text-xs">🗑️</span>
                      <span>Excluir</span>
                    </button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('');
        }
      }

      // 2. Conversas Recentes com tipografia nítida e legível (13.5px, alto contraste)
      const conversations = (user.conversations || []).filter(c => {
        if (!query) return true;
        if (normalizeText(c.title).includes(query)) return true;
        return (c.messages || []).some(m => normalizeText(m.content).includes(query));
      });

      if (!conversations.length) {
        convBox.innerHTML = `<p class="text-[12.5px] px-3 py-2" style="color: var(--text-secondary);">${query ? 'Nenhuma conversa encontrada.' : 'Nenhuma conversa recente.'}</p>`;
        return;
      }

      convBox.innerHTML = conversations.map(c => {
        const active = c.id === activeConversationId;
        return `
          <div class="group flex items-center rounded-full transition ${
            active
              ? 'bg-[#10B981]/20 text-[#34D399] font-semibold'
              : 'hover:bg-white/[0.07] font-normal'
          }" style="${active ? '' : 'color: var(--text-primary);'}">
            <button
              type="button"
              onclick="openConversation('${c.id}')"
              title="${escapeHtml(c.title || 'Nova conversa')}"
              class="flex-1 min-h-[38px] text-left pl-3 pr-1 py-2 text-[13.5px] leading-snug tracking-[-0.01em] truncate"
            >
              ${escapeHtml(c.title || 'Nova conversa')}
            </button>
            <button
              type="button"
              onclick="event.stopPropagation(); deleteConversationById('${c.id}')"
              aria-label="Excluir conversa"
              title="Excluir conversa"
              class="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 w-7 h-7 mr-1.5 rounded-full flex items-center justify-center text-[11px] hover:text-red-400 hover:bg-white/10 transition shrink-0"
            >✕</button>
          </div>
        `;
      }).join('');
    }

        function detectSafetyCrisis(text) {
      const t = normalizeText(text).trim();
      if (!t) return false;

      // Ignora humor/viagem ou terceira pessoa explícita ("meu amigo quer...")
      if (/morrendo de rir|indo pra praia|ir pra praia|viagem|ferias/.test(t)) return false;
      if (/\b(meu amigo|minha amiga|um amigo|uma amiga|alguem)\b/.test(t) && !/\beu\b|\bme\b|\bmim\b/.test(t)) return false;

      const patterns = [
        /\bme matar\b/,
        /\bsuicid/,
        /acabar com (a )?minha vida/,
        /tirar (a )?minha vida/,
        /nao aguento mais viver/,
        /nao quero mais viver/,
        /auto.?mutil/,
        /\bme cortar\b/,
        /tomar todos os remedios/,
        /overdose/,
        /seria melhor sem mim/,
        /mundo seria melhor sem mim/,
        /ninguem sentiria minha falta/
      ];
      return patterns.some(rx => rx.test(t));
    }

    function renderActiveConversation() {
      const user = getCurrentUser();
      const hero = document.getElementById('chat-welcome-hero');
      const box = document.getElementById('chat-messages-box');
      if (!user || !hero || !box) return;

      const conv = user.conversations.find(c => c.id === activeConversationId);
      const hasMessages = Boolean(conv && conv.messages && conv.messages.length > 0);

      hero.classList.toggle('hidden', hasMessages);
      box.classList.toggle('hidden', !hasMessages);
      syncComposerPlacement(hasMessages);

      if (!hasMessages) {
        box.innerHTML = '';
        return;
      }

      box.innerHTML = conv.messages.map((m, idx) => {
        if (m.role === 'user') {
          return `
            <div class="flex justify-end ux-arc-enter">
              <div class="max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-3 text-xs sm:text-sm bg-violet-700 text-white shadow-sm leading-relaxed">
                ${m.attachmentName ? `<div class="mb-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 text-[11px] font-semibold">📄 ${escapeHtml(m.attachmentName)}</div><br>` : ''}
                ${escapeHtml(m.content).replace(/\n/g, '<br>')}
              </div>
            </div>
          `;
        }

        let proposalHtml = '';
        if (m.proposedAction && m.proposedAction.status === 'pending') {
          const pa = m.proposedAction;
          proposalHtml = `
            <div class="mt-3 p-3.5 rounded-2xl border border-violet-400/50 bg-violet-500/10 space-y-2.5 text-xs">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-violet-700">🔐 AUTORIZAÇÃO NECESSÁRIA • ${escapeHtml(pa.tool)}</span>
              </div>
              <p class="leading-relaxed">${escapeHtml(pa.summary)}</p>
              <div class="flex flex-wrap gap-2">
                <button type="button" onclick="authorizeProposedAgentAction('${conv.id}', ${idx})" class="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold">
                  ✓ Autorizar ação
                </button>
                <button type="button" onclick="cancelProposedAgentAction('${conv.id}', ${idx})" class="min-h-[36px] px-3.5 py-1.5 rounded-xl border font-semibold hover:opacity-80" style="border-color: var(--border-color);">
                  Cancelar
                </button>
              </div>
            </div>
          `;
        } else if (m.proposedAction && m.proposedAction.status === 'executed') {
          proposalHtml = `<div class="mt-2.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 text-[11px] font-semibold">✓ Ação autorizada e executada com sucesso.</div>`;
        } else if (m.proposedAction && m.proposedAction.status === 'cancelled') {
          proposalHtml = `<div class="mt-2.5 px-3 py-1.5 rounded-xl bg-zinc-500/10 border border-zinc-400/40 text-[11px] opacity-80">Ação cancelada pelo usuário.</div>`;
        }

               const isCrisis = Boolean(m.isSafetyAlert);
        const isReadingThis = currentlySpokenMessageKey === `${conv.id}_${idx}`;
        return `
          <div class="flex justify-start ux-arc-enter">
            <div class="max-w-[90%] rounded-2xl rounded-tl-sm px-4 py-3 text-xs sm:text-sm border shadow-sm leading-relaxed ${isCrisis ? 'border-red-500 bg-red-50 text-red-950' : ''}" style="${isCrisis ? '' : 'background-color: var(--bg-card); border-color: var(--border-color);'}">
              ${formatAssistantMarkdown(m.content)}
              ${proposalHtml}
              <div class="mt-2.5 pt-2 border-t flex items-center justify-end" style="border-color: var(--border-color);">
                <button type="button" onclick="speakSpecificMessage('${conv.id}', ${idx})" aria-label="${isReadingThis ? 'Parar leitura em voz alta' : 'Ouvir resposta em voz alta'}" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition hover:opacity-85 ${isReadingThis ? 'bg-[#10B981]/20 text-[#34D399]' : 'opacity-75 hover:opacity-100'}">
                  <span>${isReadingThis ? '⏹' : '🔊'}</span>
                  <span>${isReadingThis ? 'Parar' : 'Ouvir'}</span>
                </button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      box.scrollTop = box.scrollHeight;
    }

    function stopActiveChatGeneration() {
      if (activeChatAbortController) {
        activeChatAbortController.abort();
        activeChatAbortController = null;
      }
      if (activeStreamTimer) {
        clearInterval(activeStreamTimer);
        activeStreamTimer = null;
      }
      if (activeStreamFinalizeFn) {
        activeStreamFinalizeFn();
        activeStreamFinalizeFn = null;
      }
      document.getElementById('chat-send-icon')?.classList.remove('hidden');
      document.getElementById('chat-stop-icon')?.classList.add('hidden');
    }

    async function handleSendMessage(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (activeChatAbortController || activeStreamTimer) {
        stopActiveChatGeneration();
        return;
      }

      const input = document.getElementById('chat-input');
      const text = (input.value || '').trim();
      if (!text && !pendingAttachment) return;

      const user = getCurrentUser();
      if (!user) return;

      let conv = user.conversations.find(c => c.id === activeConversationId);
      if (!conv) {
        conv = {
          id: 'conv_' + Date.now(),
          title: (text || pendingAttachment?.name || 'Nova conversa').slice(0, 42),
          projectId: activeProjectId || null,
          messages: [],
          createdAt: new Date().toISOString()
        };
        user.conversations.unshift(conv);
        activeConversationId = conv.id;
        if (lastAnalyzedDoc && !lastAnalyzedDoc.conversationId) {
        lastAnalyzedDoc.conversationId = conv.id;
       }
      }

      const attachedCopy = pendingAttachment ? { ...pendingAttachment } : null;
      conv.messages.push({
        role: 'user',
        content: text || `Analise o anexo: ${attachedCopy?.name || 'arquivo'}`,
        attachmentName: attachedCopy?.name || null,
        timestamp: new Date().toISOString()
      });

      input.value = '';
      pendingAttachment = null;
      renderAttachmentPreview();
      saveCurrentUser(user);
      renderConversationList();
      renderActiveConversation();

      // Verificação imediata de segurança (CVV 188 / SAMU 192)
      if (detectSafetyCrisis(text)) {
        const crisisMsg = `**Você não precisa passar por isso sozinho(a).**\n\nSe estiver em sofrimento intenso ou risco imediato, procure ajuda gratuita e sigilosa agora:\n\n• **CVV (Centro de Valorização da Vida):** ligue **188** (24h, gratuito) ou acesse cvv.org.br\n• **SAMU (Emergência):** ligue **192**\n• **Corpo de Bombeiros:** ligue **193**\n\nPor favor, fale com alguém de confiança ou um profissional de saúde.`;
        conv.messages.push({ role: 'assistant', content: crisisMsg, isSafetyAlert: true, timestamp: new Date().toISOString() });
        saveCurrentUser(user);
        renderActiveConversation();
        speakIfEnabled('Você não está sozinho. Ligue 188 para o CVV ou 192 para o SAMU.');
        return;
      }

      // Indicador visual de digitação (estilo Gemini)
      const box = document.getElementById('chat-messages-box');
      const typingEl = document.createElement('div');
      typingEl.id = 'nexus-typing-indicator';
      typingEl.className = 'flex justify-start ux-arc-enter';
      typingEl.innerHTML = `<div class="rounded-2xl rounded-tl-sm px-4 py-3 border flex items-center gap-1.5" style="background-color: var(--bg-card); border-color: var(--border-color);"><span class="nexus-typing-dot"></span><span class="nexus-typing-dot"></span><span class="nexus-typing-dot"></span></div>`;
      box.appendChild(typingEl);
      box.scrollTop = box.scrollHeight;

      document.getElementById('chat-send-icon')?.classList.add('hidden');
      document.getElementById('chat-stop-icon')?.classList.remove('hidden');

      const result = await requestNexusAssistantReply(user, conv, text, attachedCopy);
      typingEl.remove();
      document.getElementById('chat-send-icon')?.classList.remove('hidden');
      document.getElementById('chat-stop-icon')?.classList.add('hidden');

      conv.messages.push({
        role: 'assistant',
        content: result.reply,
        proposedAction: result.proposedAction || null,
        timestamp: new Date().toISOString()
      });
      saveCurrentUser(user);
      renderActiveConversation();
            speakIfEnabled(result.reply, () => {
        if (isVoiceLiveActive) restartVoiceListeningManually();
      });
    }

          async function requestNexusAssistantReply(user, conv, text, attachment) {
      const allowRoutine = backendConfig.allowRoutineContext !== false;
      const allowProjects = backendConfig.allowProjectsContext !== false;
      const allowHistory = backendConfig.allowHistoryContext !== false;
      const allowDocs = backendConfig.allowDocumentsContext !== false;

      const st = allowRoutine
        ? getCompletionStatsForDate(user, activeDateStr)
        : { pct: 0, done: 0, total: 0 };

      const activeProj = (allowProjects && conv.projectId)
        ? user.projects.find(p => p.id === conv.projectId)
        : null;

      const isHttpOrigin = window.location.protocol === 'http:' || window.location.protocol === 'https:';
      const endpointUrl = backendConfig.chatEndpoint || '/api/chat';
      if (isHttpOrigin && endpointUrl) {
        try {
          activeChatAbortController = new AbortController();
          const routineSummary = allowRoutine
            ? ((user.routines || [])
                .map(r => `- ${r.time}${r.endTime ? `-${r.endTime}` : ''}: ${r.title}`)
                .join('\n') || 'Nenhuma atividade cadastrada.')
            : 'O usuário optou por não enviar o resumo da rotina nesta conversa.';

          const sourceMessages = allowHistory ? conv.messages.slice(-16) : conv.messages.slice(-1);
          const formattedMessages = sourceMessages.map(m => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            text: m.content
          }));

          const resolvedDocContext = allowDocs
            ? (attachment?.extractedText
                ? { fileName: attachment.name, kind: attachment.type || 'documento', content: attachment.extractedText.slice(0, 250000) }
                : (lastAnalyzedDoc && lastAnalyzedDoc.conversationId === conv.id && lastAnalyzedDoc.text
                    ? { fileName: lastAnalyzedDoc.name, kind: lastAnalyzedDoc.type || 'documento', content: lastAnalyzedDoc.text.slice(0, 250000) }
                    : null))
            : null;

          const activeCsrf = user?.csrfToken || nexusCsrfToken || '';
          const res = await fetch(endpointUrl, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(activeCsrf ? { 'x-csrf-token': activeCsrf } : {})
            },
            signal: activeChatAbortController.signal,
            body: JSON.stringify({
              model: backendConfig.model || 'gemini-3.5-flash-lite',
              messages: formattedMessages,
              context: {
                responseStyle: backendConfig.detailLevel || 'equilibrado',
                communicationPreferences: {
                  detailLevel: backendConfig.detailLevel || 'equilibrado',
                  tone: backendConfig.tone || 'natural',
                  responseFormat: backendConfig.responseFormat || 'organizado'
                },
                userName: user.name,
                activeDate: activeDateStr,
                completionPercentage: st.pct,
                completedCount: st.done,
                totalScheduled: st.total,
                hardDayModeActive: allowRoutine ? isHardDayModeActive : false,
                routineSummary,
                activeProject: activeProj ? { name: activeProj.name, instructions: activeProj.instructions } : null,
                documentContext: resolvedDocContext,
                attachmentNote: (allowDocs && attachment && !attachment.extractedText) ? `Anexo: ${attachment.name}` : null
              }
            })
          });
          activeChatAbortController = null;
          if (res.ok) {
            const data = await res.json();
            let proposedAction = null;
            if (data.toolCall && ALLOWED_AGENT_TOOLS.has(data.toolCall.name)) {
              proposedAction = {
                tool: data.toolCall.name,
                args: data.toolCall.args || {},
                summary: data.toolCall.summary || `Executar ${data.toolCall.name}`,
                status: 'pending'
              };
            }
            return { reply: data.reply || 'Pronto!', proposedAction };
          } else {
            const errData = await res.json().catch(() => ({}));
            return {
              reply: `⚠️ Erro do servidor (${res.status}): ${errData.error || 'Não foi possível gerar resposta.'}`
            };
          }
        } catch (err) {
          activeChatAbortController = null;
          if (err?.name === 'AbortError') {
            return { reply: 'Geração interrompida.' };
          }
          return {
            reply: `⚠️ Falha de conexão com o Agente Gemini: ${err?.message || 'erro inesperado'}.`
          };
        }
      }

      // Motor inteligente local (fallback quando offline)
      const q = normalizeText(text);

      if (attachment?.extractedText) {
        const preview = attachment.extractedText.slice(0, 600);
        return {
          reply: `Li o arquivo **${attachment.name}** (${attachment.type}, ${attachment.extractedText.length.toLocaleString('pt-BR')} caracteres extraídos).\n\n**Trecho inicial identificado:**\n\`${preview}...\`\n\nVocê pode clicar em **"Ver texto"** ao anexar ou me perguntar o que deseja resumir ou transformar em tarefas na sua rotina!`
        };
      }

      if (/progresso|como estou|relatorio|resumo/.test(q)) {
        return {
          reply: `Olá, **${user.name}**! Em **${formatDisplayDate(activeDateStr)}** (${getWeekdayName(activeDateStr)}):\n\n• **Progresso de hoje:** ${st.pct}% (${st.done} de ${st.total} hábitos concluídos)\n• **Hábitos cadastrados:** ${user.routines.length}\n\n${st.total === 0 ? 'Adicione seu primeiro hábito na aba **Agenda de Rotina** ou me peça: *"Adicione ler 30 min às 21:00"*.' : 'Continue firme! Você pode abrir o **Passo a Passo** no topo para focar em uma tarefa por vez.'}`
        };
      }

      if (/adicion|criar|colocar|incluir/.test(q) && q.length > 10) {
        const timeMatch = text.match(/(\d{1,2}:\d{2})/);
        const extractedTime = timeMatch ? timeMatch[1].padStart(5, '0') : '09:00';
        const cleanTitle = text
          .replace(/(adicion(e|ar)|cri(e|ar)|coloc(a|ar)|inclu(a|ir))/i, '')
          .replace(/(\bàs\b|\bas\b)\s*\d{1,2}:\d{2}/i, '')
          .replace(/(na minha rotina|ao meu checklist|todos os dias|de segunda a sexta)/i, '')
          .trim()
          .slice(0, 80) || 'Nova atividade';

        return {
          reply: `Entendi! Preparei a criação do hábito **"${cleanTitle}"** às **${extractedTime}** na sua agenda.\n\nPor segurança e governança, confirme a autorização no cartão abaixo:`,
          proposedAction: {
            tool: 'create_task',
            args: { title: cleanTitle, time: extractedTime, daysOfWeek: [1, 2, 3, 4, 5] },
            summary: `Criar hábito "${cleanTitle}" às ${extractedTime} (Seg–Sex)`,
            status: 'pending'
          }
        };
      }

      return {
        reply: `Estou conectado e pronto para te ajudar, **${user.name}**!\n\nAtualmente você tem **${user.routines.length}** hábito(s) cadastrado(s) e **${st.pct}%** concluído hoje.\n\nDicas do que você pode me pedir:\n• *"Como está meu progresso?"*\n• *"Adicione estudar inglês às 19:00"*\n• Ou clique no **+** para anexar um **PDF, DOCX ou TXT** para análise.`
      };
    }

        function authorizeProposedAgentAction(convId, msgIdx) {
      const user = getCurrentUser();
      if (!user) return;
      const conv = user.conversations.find(c => c.id === convId);
      const msg = conv?.messages?.[msgIdx];
      if (!msg || !msg.proposedAction || msg.proposedAction.status !== 'pending') return;

      const pa = msg.proposedAction;
      if (!ALLOWED_AGENT_TOOLS.has(pa.tool)) return;

      if (pa.tool === 'create_habit' || pa.tool === 'create_task' || pa.tool === 'register_habit') {
        const title = String(pa.args.title || 'Nova atividade').slice(0, 120);
        const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(pa.args.time || '')) ? pa.args.time : '09:00';
        const daysOfWeek = Array.isArray(pa.args.daysOfWeek) && pa.args.daysOfWeek.length ? pa.args.daysOfWeek : [1, 2, 3, 4, 5];
        const category = String(pa.args.category || 'Geral');
        user.routines.push({ id: 'rot_' + Date.now(), title, time, endTime: '', daysOfWeek, category });
        user.routines.sort((a, b) => a.time.localeCompare(b.time));
      } else if (pa.tool === 'complete_habit' || pa.tool === 'complete_task') {
        const q = normalizeText(pa.args.titleQuery || pa.args.title || '');
        const target = user.routines.find(r => normalizeText(r.title).includes(q));
        if (target) {
          if (!user.logs[activeDateStr]) user.logs[activeDateStr] = {};
          user.logs[activeDateStr][target.id] = true;
        }
      } else if (pa.tool === 'add_inbox_task') {
        const title = String(pa.args.title || '').trim().slice(0, 120);
        if (title) {
          if (!Array.isArray(user.inboxTasks)) user.inboxTasks = [];
          user.inboxTasks.unshift({ id: 'inb_' + Date.now(), title, done: false, createdAt: new Date().toISOString() });
        }
      } else if (pa.tool === 'register_expense') {
        const name = String(pa.args.name || 'Gasto').trim().slice(0, 80);
        const value = Math.max(0.01, Number(pa.args.value) || 0);
        const brand = detectBrandFromText(name);
        const category = brand ? brand.cat : (pa.args.category || 'Outros');
        const recurring = Boolean(pa.args.recurring || brand?.cat === 'Assinaturas');
        financeData.transactions.unshift({
          id: 'tx_' + Date.now(),
          name,
          value,
          month: new Date().getMonth(),
          category,
          recurring,
          dateStr: new Date().toLocaleDateString('pt-BR'),
          brandKey: brand ? brand.key : null
        });
        saveFinanceData();
        renderFinanceUI();
      }

      pa.status = 'executed';
      user.agentActionLogs.push({
        tool: pa.tool,
        summary: pa.summary,
        status: 'Executado (Autorizado)',
        timestamp: new Date().toISOString()
      });
      saveCurrentUser(user);
      renderActiveConversation();
      renderRoutineManager();
      renderDailyChecklist();
      refreshAnalyticsViews();
      showToast('Ação autorizada e executada pelo Agente Gemini!', null, 'success');
    }

    function cancelProposedAgentAction(convId, msgIdx) {
      const user = getCurrentUser();
      if (!user) return;
      const conv = user.conversations.find(c => c.id === convId);
      const msg = conv?.messages?.[msgIdx];
      if (!msg || !msg.proposedAction) return;
      msg.proposedAction.status = 'cancelled';
      user.agentActionLogs.push({
        tool: msg.proposedAction.tool,
        summary: msg.proposedAction.summary,
        status: 'Cancelado pelo usuário',
        timestamp: new Date().toISOString()
      });
      saveCurrentUser(user);
      renderActiveConversation();
      showToast('Ação cancelada.', null, 'info');
    }

       // =========================================================================
    // 14. VOZ (COMANDOS DE ACESSIBILIDADE, DITADO, TTS E VOZ AO VIVO)
    // =========================================================================
    let speechRecognitionInstance = null;
    let isVoiceLiveActive = false;
    let isAssistantSpeaking = false;

    function getSpeechRecognitionConstructor() {
      return window.SpeechRecognition || window.webkitSpeechRecognition || null;
    }

    function speakIfEnabled(text, onEndCallback = null) {
      const cleanText = String(text || '')
        .replace(/```[\s\(\S\)]*?```/g, ' bloco de código ')
        .replace(/[*`#_>-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 700);

      if (!cleanText || (!prefs.ttsEnabled && !isVoiceLiveActive)) {
        if (typeof onEndCallback === 'function') onEndCallback();
        return;
      }

      if (!('speechSynthesis' in window)) {
        if (typeof onEndCallback === 'function') onEndCallback();
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(cleanText);
        utter.lang = 'pt-BR';
        utter.rate = 1.03;

        isAssistantSpeaking = true;
        utter.onend = () => {
          isAssistantSpeaking = false;
          if (typeof onEndCallback === 'function') onEndCallback();
        };
        utter.onerror = () => {
          isAssistantSpeaking = false;
          if (typeof onEndCallback === 'function') onEndCallback();
        };

        window.speechSynthesis.speak(utter);
      } catch (_) {
        isAssistantSpeaking = false;
        if (typeof onEndCallback === 'function') onEndCallback();
      }
    }
     function readLastAssistantReplyAloud() {
      const user = getCurrentUser();
      const conv = user?.conversations?.find(c => c.id === activeConversationId);
      const lastAssistant = [...(conv?.messages || [])].reverse().find(m => m.role === 'assistant');
      if (!lastAssistant) {
        showToast('Ainda não há resposta do assistente para ler.', null, 'info');
        return;
      }
      const prevTts = prefs.ttsEnabled;
      prefs.ttsEnabled = true;
      speakIfEnabled(lastAssistant.content, () => {
        prefs.ttsEnabled = prevTts;
      });
      showToast('Lendo resposta em voz alta...', null, 'info');
    }

        let currentlySpokenMessageKey = null;

    function speakSpecificMessage(convId, msgIdx) {
      if (!('speechSynthesis' in window)) {
        showToast('Leitura em voz alta não suportada neste navegador.', null, 'warning');
        return;
      }

      const key = `${convId}_${msgIdx}`;
      if (currentlySpokenMessageKey === key && window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        currentlySpokenMessageKey = null;
        renderActiveConversation();
        return;
      }

      const user = getCurrentUser();
      const conv = user?.conversations?.find(c => c.id === convId);
      const msg = conv?.messages?.[msgIdx];
      if (!msg || !msg.content) return;

      currentlySpokenMessageKey = key;
      renderActiveConversation();

      const prevTts = prefs.ttsEnabled;
      prefs.ttsEnabled = true;
      speakIfEnabled(msg.content, () => {
        prefs.ttsEnabled = prevTts;
        if (currentlySpokenMessageKey === key) {
          currentlySpokenMessageKey = null;
          renderActiveConversation();
        }
      });
    }

    function tryExecuteVoiceAccessibilityCommand(rawTranscript) {
      const cmd = normalizeText(rawTranscript).trim();
      if (!cmd) return false;

      // Navegação por voz entre telas
      if (/\b(abrir|ir para|mostrar)\b.*\b(chat|conversa|inicio)\b/.test(cmd)) {
        switchMainView('chat');
        showToast('Comando de voz: Chat aberto.', null, 'success');
        speakIfEnabled('Abrindo chat.');
        return true;
      }
      if (/\b(abrir|ir para|mostrar)\b.*\b(rotina|agenda|habitos)\b/.test(cmd)) {
        switchMainView('rotina');
        showToast('Comando de voz: Agenda de Rotina aberta.', null, 'success');
        speakIfEnabled('Abrindo agenda de rotina.');
        return true;
      }
      if (/\b(abrir|ir para|mostrar)\b.*\b(faturas|cartao|gastos)\b/.test(cmd)) {
        switchMainView('faturas');
        showToast('Comando de voz: Faturas do Cartão abertas.', null, 'success');
        speakIfEnabled('Abrindo faturas do cartão.');
        return true;
      }
      if (/\b(abrir|ir para|mostrar)\b.*\b(projetos)\b/.test(cmd)) {
        switchMainView('projetos');
        showToast('Comando de voz: Projetos abertos.', null, 'success');
        speakIfEnabled('Abrindo projetos.');
        return true;
      }
      if (/\b(abrir|ir para|mostrar)\b.*\b(painel|produtividade)\b/.test(cmd)) {
        switchMainView('painel');
        showToast('Comando de voz: Painel aberto.', null, 'success');
        speakIfEnabled('Abrindo painel de produtividade.');
        return true;
      }
      if (/\b(abrir|ir para|mostrar)\b.*\b(relatorios)\b/.test(cmd)) {
        switchMainView('relatorios');
        showToast('Comando de voz: Relatórios abertos.', null, 'success');
        speakIfEnabled('Abrindo relatórios.');
        return true;
      }
      if (/\b(abrir|ir para)\b.*\b(configuracoes|acessibilidade)\b/.test(cmd)) {
        openSettings('acessibilidade');
        showToast('Comando de voz: Configurações de acessibilidade.', null, 'success');
        speakIfEnabled('Abrindo configurações de acessibilidade.');
        return true;
      }

      // Recursos inclusivos por voz
      if (/\b(alto contraste|contraste)\b/.test(cmd)) {
        prefs.highContrast = !prefs.highContrast;
        savePrefs();
        const msg = prefs.highContrast ? 'Alto contraste ativado.' : 'Alto contraste desativado.';
        showToast(msg, null, 'success');
        speakIfEnabled(msg);
        return true;
      }
      if (/\b(dislexia|fonte lexend)\b/.test(cmd)) {
        prefs.dyslexiaFont = !prefs.dyslexiaFont;
        savePrefs();
        const msg = prefs.dyslexiaFont ? 'Fonte para dislexia ativada.' : 'Fonte padrão restaurada.';
        showToast(msg, null, 'success');
        speakIfEnabled(msg);
        return true;
      }
      if (/\b(dia dificil|rotina minima)\b/.test(cmd)) {
        toggleHardDayMode();
        speakIfEnabled(isHardDayModeActive ? 'Modo dia difícil ativado.' : 'Rotina completa restaurada.');
        return true;
      }
      if (/\b(passo a passo|rotina visual)\b/.test(cmd)) {
        toggleVisualRoutineModal();
        speakIfEnabled('Abrindo rotina visual passo a passo.');
        return true;
      }
      if (/\b(ler resposta|leia a resposta|repetir resposta)\b/.test(cmd)) {
        readLastAssistantReplyAloud();
        return true;
      }
      if (/\b(parar voz|silencio|calar)\b/.test(cmd)) {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        stopVoiceLiveSession();
        showToast('Voz interrompida.', null, 'info');
        return true;
      }

      return false;
    }

    function formatSpeechErrorMessage(errCode) {
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
        return 'Permissão de microfone negada. Clique no cadeado ao lado da URL e libere o microfone.';
      }
      if (errCode === 'no-speech') {
        return 'Nenhuma fala detectada. Tente falar mais perto do microfone.';
      }
      if (errCode === 'audio-capture') {
        return 'Nenhum microfone encontrado conectado neste dispositivo.';
      }
      if (errCode === 'network') {
        return 'O reconhecimento de voz precisa de conexão com a internet.';
      }
      return 'Não foi possível capturar o áudio. Verifique seu microfone e tente novamente.';
    }

    function startSingleVoiceDictation() {
      const SR = getSpeechRecognitionConstructor();
      if (!SR) {
        showToast('Seu navegador não suporta comando de voz (use Chrome, Edge ou Brave).', null, 'warning');
        return;
      }

      if (speechRecognitionInstance) {
        try { speechRecognitionInstance.abort(); } catch (_) {}
        speechRecognitionInstance = null;
      }

      const rec = new SR();
      rec.lang = 'pt-BR';
      rec.interimResults = true;
      rec.continuous = false;

      const label = document.getElementById('mic-status-label');
      const input = document.getElementById('chat-input');
      const baseText = input ? input.value : '';
      let finalTranscript = '';

      if (label) {
        label.textContent = '🎙️ Ouvindo comando ou mensagem...';
        label.classList.remove('hidden');
      }

      rec.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const piece = ev.results[i][0]?.transcript || '';
          if (ev.results[i].isFinal) {
            finalTranscript += piece;
          } else {
            interim += piece;
          }
        }
        if (input) {
          const preview = (finalTranscript || interim).trim();
          input.value = baseText ? `${baseText} ${preview}` : preview;
        }
      };

      rec.onend = () => {
        if (label) label.classList.add('hidden');
        speechRecognitionInstance = null;
        const spoken = finalTranscript.trim();
        if (!spoken) return;

        // Se for um comando de voz de acessibilidade/navegação, executa na hora e limpa o campo
        if (tryExecuteVoiceAccessibilityCommand(spoken)) {
          if (input) input.value = baseText;
        } else {
          showToast('Texto transcrito! Pressione Enter ou clique em Enviar.', null, 'success');
        }
      };

      rec.onerror = (ev) => {
        if (label) label.classList.add('hidden');
        speechRecognitionInstance = null;
        if (ev.error !== 'aborted') {
          showToast(formatSpeechErrorMessage(ev.error), null, 'warning');
        }
      };

      try {
        rec.start();
        speechRecognitionInstance = rec;
      } catch (_) {
        if (label) label.classList.add('hidden');
        showToast('Não foi possível iniciar o microfone.', null, 'error');
      }
    }

    function toggleNexusVoiceLive() {
      if (isVoiceLiveActive) {
        stopVoiceLiveSession();
        return;
      }
      const SR = getSpeechRecognitionConstructor();
      if (!SR) {
        showToast('Seu navegador não suporta conversa por voz ao vivo (use Chrome ou Edge).', null, 'warning');
        return;
      }
      isVoiceLiveActive = true;
      document.getElementById('nexus-voice-overlay')?.classList.remove('hidden');
      restartVoiceListeningManually();
    }

    function restartVoiceListeningManually() {
      if (!isVoiceLiveActive || isAssistantSpeaking) return;
      const SR = getSpeechRecognitionConstructor();
      if (!SR) {
        stopVoiceLiveSession();
        return;
      }

      if (speechRecognitionInstance) {
        try { speechRecognitionInstance.abort(); } catch (_) {}
      }

      const rec = new SR();
      rec.lang = 'pt-BR';
      rec.interimResults = false;
      rec.continuous = false;

      rec.onresult = (ev) => {
        const transcript = (ev.results?.[0]?.[0]?.transcript || '').trim();
        if (!transcript) return;

        if (tryExecuteVoiceAccessibilityCommand(transcript)) {
          setTimeout(() => {
            if (isVoiceLiveActive && !isAssistantSpeaking) restartVoiceListeningManually();
          }, 900);
          return;
        }

        const input = document.getElementById('chat-input');
        if (input) {
          input.value = transcript;
          handleSendMessage(new Event('submit'));
        }
      };

      rec.onend = () => {
        speechRecognitionInstance = null;
        // Continua ouvindo automaticamente enquanto o modo voz ao vivo estiver aberto
        if (isVoiceLiveActive && !isAssistantSpeaking) {
          setTimeout(() => restartVoiceListeningManually(), 350);
        }
      };

      rec.onerror = (ev) => {
        speechRecognitionInstance = null;
        if (ev.error === 'not-allowed' || ev.error === 'audio-capture') {
          showToast(formatSpeechErrorMessage(ev.error), null, 'error');
          stopVoiceLiveSession();
        } else if (isVoiceLiveActive && ev.error === 'no-speech') {
          setTimeout(() => restartVoiceListeningManually(), 350);
        }
      };

      try {
        rec.start();
        speechRecognitionInstance = rec;
      } catch (_) {}
    }

    function stopVoiceLiveSession() {
      isVoiceLiveActive = false;
      isAssistantSpeaking = false;
      document.getElementById('nexus-voice-overlay')?.classList.add('hidden');
      if (speechRecognitionInstance) {
        try { speechRecognitionInstance.abort(); } catch (_) {}
        speechRecognitionInstance = null;
      }
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    }
        // =========================================================================
    // 15. PAINEL DE CONFIGURAÇÕES COMPLETO (CONTA, GEMINI, ACESSIBILIDADE, LGPD)
    // =========================================================================
    const SETTINGS_NAV_ITEMS = [
      { key: 'conta', label: 'Minha conta & LGPD', icon: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>` },
      { key: 'ia', label: 'Agente Gemini', icon: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/></svg>` },
      { key: 'acessibilidade', label: 'Acessibilidade', icon: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="1.5"/><path d="m5 9 7 1 7-1"/><path d="m9 21 3-7 3 7"/><path d="M12 10v4"/></svg>` },
      { key: 'ajuda', label: 'Ajuda e dicionário', icon: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>` },
      { key: 'privacidade', label: 'Privacidade e preferências', icon: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>` },
      { key: 'lgpd', label: 'LGPD e termos', icon: `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/></svg>` }
    ];

    function openSettings(tab = 'conta', ev = null) {
      switchSettingsTab(tab);
      openAnimatedModal('settings-modal', ev);
    }

    function closeSettings() {
      closeAnimatedModal('settings-modal');
    }

    function editCurrentUserNamePrompt() {
      const user = getCurrentUser();
      if (!user) return;
      const newName = prompt('Como você gostaria de ser chamado no Nexus?', user.name);
      if (newName === null) return;
      const trimmed = newName.trim().slice(0, 80);
      if (!trimmed) {
        showToast('O nome não pode ficar vazio.', null, 'warning');
        return;
      }
      user.name = trimmed;
      saveCurrentUser(user);

      const initial = trimmed.charAt(0).toUpperCase();
      const sbInitial = document.getElementById('sidebar-avatar-initial');
      const mobInitial = document.getElementById('mobile-header-avatar');
      const sbName = document.getElementById('sidebar-user-name');
      const heroName = document.getElementById('hero-user-name');
      if (sbInitial) sbInitial.textContent = initial;
      if (mobInitial) mobInitial.textContent = initial;
      if (sbName) sbName.textContent = trimmed;
      if (heroName) heroName.textContent = trimmed.split(' ')[0];

      switchSettingsTab('conta');
      showToast('Nome de exibição atualizado!', null, 'success');
    }

    function switchSettingsTab(tab) {
      document.querySelectorAll('.settings-nav-btn').forEach(btn => {
        const key = btn.dataset.stab;
        const active = key === tab;
        const meta = SETTINGS_NAV_ITEMS.find(i => i.key === key);
        btn.classList.toggle('active', active);

        if (meta) {
          btn.innerHTML = `<span class="flex items-center gap-2.5">${meta.icon}<span>${meta.label}</span></span>`;
        }

        if (active) {
          btn.style.backgroundColor = 'rgba(16, 185, 129, 0.14)';
          btn.style.color = '#34D399';
          btn.style.border = '1px solid rgba(16, 185, 129, 0.35)';
          btn.style.fontWeight = '600';
        } else {
          btn.style.backgroundColor = 'transparent';
          btn.style.color = '#94A3B8';
          btn.style.border = '1px solid transparent';
          btn.style.fontWeight = '500';
        }
      });

      const area = document.getElementById('settings-content-area');
      const user = getCurrentUser();
      if (!area) return;

      if (tab === 'conta') {
        const initial = (user?.name || 'U').charAt(0).toUpperCase();
        const habitsCount = String((user?.routines || []).length).padStart(2, '0');
        const convsCount = String((user?.conversations || []).length).padStart(2, '0');
        const projectsCount = String((user?.projects || []).length).padStart(2, '0');

        area.innerHTML = `
          <div class="space-y-6 text-xs text-[#F8FAFC]">
            <!-- Cabeçalho -->
            <div>
              <h3 class="font-editorial text-2xl font-bold text-[#F8FAFC]">Minha conta & LGPD</h3>
              <p class="text-[#94A3B8] mt-1">Gerencie suas informações e os dados da sua conta.</p>
            </div>

            ${user ? `
              <!-- Linha 1: Cards Perfil + Resumo da Conta -->
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <!-- Card Perfil -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 flex flex-col justify-between gap-4">
                  <div class="space-y-4">
                    <div class="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                      <svg class="w-3.5 h-3.5 text-[#34D399]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      <span>Perfil</span>
                    </div>

                    <div class="flex items-center gap-3.5">
                      <div class="w-11 h-11 rounded-full bg-[#10B981] text-[#0F1115] font-extrabold text-base flex items-center justify-center shrink-0 shadow-sm">
                        ${escapeHtml(initial)}
                      </div>
                      <div class="min-w-0">
                        <p class="text-sm font-bold text-[#F8FAFC] truncate">${escapeHtml(user.name)}</p>
                        <p class="text-[11px] text-[#94A3B8] truncate">${escapeHtml(user.email)}</p>
                        <span class="inline-block mt-1.5 px-2 py-0.5 rounded-md bg-[#10B981]/15 border border-[#10B981]/30 text-[10px] font-semibold text-[#34D399]">
                          Conta ativa
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <button type="button" onclick="editCurrentUserNamePrompt()" class="min-h-[34px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition">
                      Editar perfil
                    </button>
                  </div>
                </div>

                <!-- Card Resumo da Conta -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 flex flex-col justify-between gap-3">
                  <div class="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    <svg class="w-3.5 h-3.5 text-[#34D399]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="12" y2="18"/></svg>
                    <span>Resumo da Conta</span>
                  </div>

                  <div class="divide-y divide-[#2A2F3A]">
                    <div class="py-2.5 flex items-center justify-between">
                      <span class="flex items-center gap-2 text-[#94A3B8]">
                        <span class="text-[#34D399]">✓</span>
                        <span>Hábitos ativos:</span>
                      </span>
                      <span class="font-mono text-sm font-bold text-[#F8FAFC]">${habitsCount}</span>
                    </div>

                    <div class="py-2.5 flex items-center justify-between">
                      <span class="flex items-center gap-2 text-[#94A3B8]">
                        <span class="text-[#94A3B8]">💬</span>
                        <span>Conversas:</span>
                      </span>
                      <span class="font-mono text-sm font-bold text-[#F8FAFC]">${convsCount}</span>
                    </div>

                    <div class="pt-2.5 flex items-center justify-between">
                      <span class="flex items-center gap-2 text-[#94A3B8]">
                        <span class="text-[#94A3B8]">📁</span>
                        <span>Projetos:</span>
                      </span>
                      <span class="font-mono text-sm font-bold text-[#F8FAFC]">${projectsCount}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Linha 2: Gerenciamento de Dados -->
              <div class="space-y-3">
                <div>
                  <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Gerenciamento de Dados</h4>
                  <p class="text-[11px] text-[#64748B] mt-0.5">Seus dados, sob seu controle.</p>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 flex flex-col justify-between gap-4">
                    <div class="space-y-1">
                      <p class="text-sm font-bold text-[#F8FAFC]">Exportar backup (.json)</p>
                      <p class="text-[11px] text-[#94A3B8] leading-relaxed">Baixe uma cópia local dos seus hábitos, conversas e configurações.</p>
                    </div>
                    <button type="button" onclick="exportUserBackupJSON()" class="w-full min-h-[38px] px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold transition shadow-sm">
                      Exportar backup
                    </button>
                  </div>

                  <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 flex flex-col justify-between gap-4">
                    <div class="space-y-1">
                      <p class="text-sm font-bold text-[#F8FAFC]">Importar backup (.json)</p>
                      <p class="text-[11px] text-[#94A3B8] leading-relaxed">Restaure dados de um arquivo anterior. Substitui registros atuais.</p>
                    </div>
                    <label class="w-full min-h-[38px] px-4 py-2 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-[#F8FAFC] text-xs font-semibold cursor-pointer inline-flex items-center justify-center transition">
                      Importar backup
                      <input type="file" accept=".json,application/json" onchange="prepareImportBackupFile(event)" class="hidden" />
                    </label>
                  </div>
                </div>
              </div>

              <!-- Linha 3: Segurança e Conta -->
              <div class="space-y-2.5">
                <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Segurança e Conta</h4>
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p class="text-sm font-bold text-[#F8FAFC]">Sair da conta</p>
                    <p class="text-[11px] text-[#94A3B8] mt-0.5">Encerra sua sessão atual neste navegador.</p>
                  </div>
                  <button type="button" onclick="handleLogout()" class="min-h-[36px] px-4 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#3A4150] text-xs font-semibold text-[#F8FAFC] transition shrink-0">
                    Sair da conta
                  </button>
                </div>
              </div>

              <!-- Linha 4: Zona de Perigo -->
              <div class="space-y-2.5">
                <h4 class="text-[11px] font-bold uppercase tracking-wider text-red-400">Zona de Perigo</h4>
                <div class="rounded-2xl border border-red-500/35 bg-red-950/15 p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p class="text-sm font-bold text-red-400">Excluir permanentemente minha conta</p>
                    <p class="text-[11px] text-[#94A3B8] mt-0.5">Remove todos os dados locais e encerra o acesso de forma irreversível (LGPD Art. 18).</p>
                  </div>
                  <button type="button" onclick="openDeleteAccountModal(event)" class="min-h-[36px] px-4 py-1.5 rounded-xl bg-red-900/60 hover:bg-red-700 border border-red-500/40 text-xs font-bold text-red-100 transition shrink-0">
                    Excluir conta
                  </button>
                </div>
              </div>
            ` : `<p class="text-[#94A3B8]">Faça login para visualizar os detalhes da sua conta.</p>`}
          </div>
        `;
               } else if (tab === 'ia') {
        const modelLabels = {
          'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
          'gemini-3.5-flash': 'Gemini 3.5 Flash'
        };
        const currentModelName = modelLabels[backendConfig.model] || backendConfig.model || 'Gemini 3.5 Flash Lite';

        const renderAgentSwitch = (id, title, desc, checked, key) => `
          <div class="py-3.5 flex items-center justify-between gap-4">
            <div class="min-w-0 flex-1">
              <label for="${id}" class="text-[13px] font-semibold text-[#F8FAFC] cursor-pointer block leading-snug">
                ${title}
              </label>
              <p class="text-[11px] text-[#94A3B8] mt-0.5 leading-relaxed">
                ${desc}
              </p>
            </div>
            <button
              id="${id}"
              type="button"
              role="switch"
              aria-checked="${checked}"
              aria-label="${title}"
              onclick="toggleAgentContextPref('${key}')"
              class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#10B981] focus:ring-offset-2 focus:ring-offset-[#14171D] ${
                checked ? 'bg-[#10B981]' : 'bg-[#2A2F3A] hover:bg-[#343B49]'
              }"
            >
              <span
                aria-hidden="true"
                class="pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-md ring-0 transition duration-200 ease-in-out ${
                  checked ? 'translate-x-5 bg-white' : 'translate-x-0 bg-[#CBD5E1]'
                }"
              ></span>
            </button>
          </div>
        `;

        const protectedActions = [
          { name: 'Criar tarefas', desc: 'Adicionar compromissos pontuais na agenda' },
          { name: 'Editar atividades', desc: 'Alterar horários ou dias de hábitos existentes' },
          { name: 'Excluir informações', desc: 'Remover registros da rotina ou listas' },
          { name: 'Criar hábitos', desc: 'Cadastrar novos hábitos recorrentes' },
          { name: 'Realizar lançamentos', desc: 'Registrar despesas na aba Faturas do Cartão' }
        ];

        area.innerHTML = `
          <form onsubmit="saveGeminiSettingsForm(event)" class="space-y-5 text-xs text-[#F8FAFC]">
            <!-- 1. Cabeçalho + Estado e Disponibilidade -->
            <div class="space-y-3">
              <div>
                <h3 class="font-editorial text-2xl font-bold text-[#F8FAFC]">Agente Gemini</h3>
                <p class="text-[#94A3B8] mt-1 leading-relaxed">
                  Assistente integrado para auxiliar na sua organização pessoal, análise de documentos e execução de tarefas autorizadas.
                </p>
              </div>

              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div class="space-y-0.5">
                  <span class="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">Status</span>
                  <span class="inline-flex items-center gap-1.5 text-xs font-bold text-[#34D399]">
                    <span class="w-2 h-2 rounded-full bg-[#10B981]"></span>
                    Disponível
                  </span>
                </div>
                <div class="space-y-0.5">
                  <span class="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">Modelo ativo</span>
                  <span class="text-xs font-semibold text-[#F8FAFC] truncate block">${escapeHtml(currentModelName)}</span>
                </div>
                <div class="space-y-0.5">
                  <span class="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">Preferências</span>
                  <span id="agent-top-sync-status" class="text-xs font-semibold ${agentSettingsDirty ? 'text-amber-400' : 'text-[#34D399]'}">
                    ${agentSettingsDirty ? 'Alterações pendentes' : 'Configurações salvas'}
                  </span>
                </div>
                <div class="space-y-0.5">
                  <span class="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">Canal</span>
                  <span class="text-xs font-semibold text-[#F8FAFC]">Acesso pelo chat</span>
                </div>
              </div>
            </div>

            <!-- 2. Modelo e Comunicação -->
            <div class="space-y-2">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Modelo e Comunicação</h4>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div class="space-y-1.5">
                  <label class="font-semibold text-[#F8FAFC] block" for="cfg-model">Modelo de linguagem</label>
                  <select id="cfg-model" onchange="markAgentSettingsDirty()" class="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer">
                    <option value="gemini-3.5-flash-lite" ${backendConfig.model === 'gemini-3.5-flash-lite' ? 'selected' : ''}>Gemini 3.5 Flash Lite (Rápido & Recomendado)</option>
                    <option value="gemini-3.5-flash" ${backendConfig.model === 'gemini-3.5-flash' ? 'selected' : ''}>Gemini 3.5 Flash (Análise Profunda)</option>
                  </select>
                </div>

                <div class="space-y-1.5">
                  <label class="font-semibold text-[#F8FAFC] block" for="cfg-detail">Nível de detalhamento</label>
                  <select id="cfg-detail" onchange="markAgentSettingsDirty()" class="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer">
                    <option value="conciso" ${backendConfig.detailLevel === 'conciso' ? 'selected' : ''}>Conciso (Direto ao ponto)</option>
                    <option value="equilibrado" ${backendConfig.detailLevel === 'equilibrado' ? 'selected' : ''}>Equilibrado (Claro e prático)</option>
                    <option value="detalhado" ${backendConfig.detailLevel === 'detalhado' ? 'selected' : ''}>Detalhado (Completo e aprofundado)</option>
                  </select>
                </div>

                <div class="space-y-1.5">
                  <label class="font-semibold text-[#F8FAFC] block" for="cfg-tone">Tom de comunicação</label>
                  <select id="cfg-tone" onchange="markAgentSettingsDirty()" class="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer">
                    <option value="natural" ${backendConfig.tone === 'natural' ? 'selected' : ''}>Natural e amigável</option>
                    <option value="profissional" ${backendConfig.tone === 'profissional' ? 'selected' : ''}>Profissional</option>
                    <option value="objetivo" ${backendConfig.tone === 'objetivo' ? 'selected' : ''}>Direto e objetivo</option>
                  </select>
                </div>

                <div class="space-y-1.5">
                  <label class="font-semibold text-[#F8FAFC] block" for="cfg-format">Formato das respostas</label>
                  <select id="cfg-format" onchange="markAgentSettingsDirty()" class="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer">
                    <option value="organizado" ${backendConfig.responseFormat === 'organizado' ? 'selected' : ''}>Texto organizado</option>
                    <option value="listas" ${backendConfig.responseFormat === 'listas' ? 'selected' : ''}>Listas e tópicos</option>
                    <option value="passo_a_passo" ${backendConfig.responseFormat === 'passo_a_passo' ? 'selected' : ''}>Explicações passo a passo</option>
                  </select>
                </div>
              </div>
            </div>

            <!-- 3. Contexto e Personalização -->
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Contexto e Personalização</h4>
                <span class="text-[10px] text-[#64748B]">Controle real do que é enviado ao modelo</span>
              </div>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] px-5 py-1 divide-y divide-[#2A2F3A]">
                ${renderAgentSwitch(
                  'sw-ctx-routine',
                  'Resumo da rotina',
                  'Permite consultar seus horários, hábitos ativos e progresso diário.',
                  backendConfig.allowRoutineContext !== false,
                  'allowRoutineContext'
                )}
                ${renderAgentSwitch(
                  'sw-ctx-projects',
                  'Contexto dos projetos',
                  'Permite considerar o notebook ativo e suas diretrizes personalizadas.',
                  backendConfig.allowProjectsContext !== false,
                  'allowProjectsContext'
                )}
                ${renderAgentSwitch(
                  'sw-ctx-history',
                  'Histórico da conversa',
                  'Utiliza mensagens anteriores da sessão atual para manter a continuidade.',
                  backendConfig.allowHistoryContext !== false,
                  'allowHistoryContext'
                )}
                ${renderAgentSwitch(
                  'sw-ctx-docs',
                  'Documentos enviados',
                  'Permite utilizar o conteúdo de arquivos (PDF, DOCX, TXT) anexados na conversa.',
                  backendConfig.allowDocumentsContext !== false,
                  'allowDocumentsContext'
                )}
              </div>
            </div>

            <!-- 4. Autonomia e Autorização (Function Calling) -->
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Autonomia e Autorização</h4>
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#10B981]/10 border border-[#10B981]/30 text-[10px] font-semibold text-[#34D399]">
                  Proteção obrigatória
                </span>
              </div>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-3">
                <div class="divide-y divide-[#2A2F3A]">
                  ${protectedActions.map((act, i) => `
                    <div class="${i === 0 ? 'pb-2.5' : 'py-2.5'} flex items-center justify-between gap-3">
                      <div>
                        <p class="text-xs font-semibold text-[#F8FAFC]">${act.name}</p>
                        <p class="text-[11px] text-[#64748B]">${act.desc}</p>
                      </div>
                      <span class="shrink-0 px-2.5 py-1 rounded-lg bg-[#10B981]/12 border border-[#10B981]/30 text-[11px] font-semibold text-[#34D399]">
                        Exige confirmação
                      </span>
                    </div>
                  `).join('')}
                </div>
                <div class="pt-2 border-t border-[#2A2F3A] flex items-start gap-2 text-[11px] text-[#94A3B8] leading-relaxed">
                  <span class="shrink-0">${getLucideSvg('shield-check')}</span>
                  <span>O Gemini pode sugerir alterações e preparar ações, mas nenhuma operação será executada sem a sua autorização explícita no chat.</span>
                </div>
              </div>
            </div>

            <!-- 5. Recursos Disponíveis -->
            <div class="space-y-2">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Recursos Disponíveis</h4>
              <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-bold text-[#F8FAFC]">Conversação por voz</span>
                    <span class="px-1.5 py-0.5 rounded bg-[#10B981]/10 text-[10px] font-semibold text-[#34D399]">Ativo</span>
                  </div>
                  <ul class="text-[11px] text-[#94A3B8] space-y-1">
                    <li>• Ditado de mensagens</li>
                    <li>• Interação por áudio ao vivo</li>
                  </ul>
                </div>

                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-bold text-[#F8FAFC]">Análise de documentos</span>
                    <span class="px-1.5 py-0.5 rounded bg-[#10B981]/10 text-[10px] font-semibold text-[#34D399]">Ativo</span>
                  </div>
                  <p class="text-[11px] text-[#94A3B8] leading-relaxed">
                    Extração local para PDF, DOCX, TXT, MD, CSV e JSON.
                  </p>
                </div>

                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-bold text-[#F8FAFC]">Integração com rotina</span>
                    <span class="px-1.5 py-0.5 rounded bg-[#10B981]/10 text-[10px] font-semibold text-[#34D399]">Ativo</span>
                  </div>
                  <ul class="text-[11px] text-[#94A3B8] space-y-1">
                    <li>• Consulta e planejamento</li>
                    <li>• Propostas mediante aceite</li>
                  </ul>
                </div>
              </div>
            </div>

            <!-- Rodapé fixo com indicador de alterações pendentes -->
            <div class="sticky bottom-0 pt-3 pb-1 border-t border-[#2A2F3A] flex flex-wrap items-center justify-between gap-3" style="background-color: var(--bg-card);">
              <span id="agent-footer-sync-status" class="text-[11px] font-medium ${agentSettingsDirty ? 'text-amber-400' : 'text-[#94A3B8]'}">
                ${agentSettingsDirty ? '● Alterações não salvas' : '✓ Preferências sincronizadas'}
              </span>
              <div class="flex items-center gap-2">
                <button type="button" onclick="resetAgentSettingsDefaults()" class="min-h-[38px] px-3.5 py-2 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#3A4150] text-xs font-semibold text-[#94A3B8] hover:text-[#F8FAFC] transition">
                  Restaurar padrão
                </button>
                <button type="submit" class="primary-action-btn min-h-[38px] px-5 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#0F1115] text-xs font-bold transition shadow-sm">
                  Salvar preferências
                </button>
              </div>
            </div>
          </form>
        `;
      } else if (tab === 'acessibilidade') {
        const renderToggleSwitch = (id, label, description, checked, onChangeCode) => `
          <div class="py-3.5 flex items-center justify-between gap-4">
            <div class="min-w-0 flex-1">
              <label for="${id}" class="text-[13px] font-semibold text-[#F8FAFC] cursor-pointer block leading-snug">
                ${label}
              </label>
              <p class="text-[11px] text-[#94A3B8] mt-0.5 leading-relaxed">
                ${description}
              </p>
            </div>
            <button
              id="${id}"
              type="button"
              role="switch"
              aria-checked="${checked}"
              aria-label="${label}"
              onclick="${onChangeCode}"
              class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#10B981] focus:ring-offset-2 focus:ring-offset-[#14171D] ${
                checked ? 'bg-[#10B981]' : 'bg-[#2A2F3A] hover:bg-[#343B49]'
              }"
            >
              <span
                aria-hidden="true"
                class="pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-md ring-0 transition duration-200 ease-in-out ${
                  checked ? 'translate-x-5 bg-white' : 'translate-x-0 bg-[#CBD5E1]'
                }"
              ></span>
            </button>
          </div>
        `;

        area.innerHTML = `
          <div class="space-y-5 text-xs text-[#F8FAFC]">
            <!-- Cabeçalho -->
            <div>
              <h3 class="font-editorial text-2xl font-bold text-[#F8FAFC]">Acessibilidade Inclusiva</h3>
              <p class="text-[#94A3B8] mt-1">Personalize conforto visual, leitura, voz e suporte em Libras.</p>
            </div>

            <!-- 1. Aparência e Leitura -->
            <div class="space-y-2">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Aparência e Leitura</h4>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] px-5 py-1 divide-y divide-[#2A2F3A]">
                <!-- Paleta de cores -->
                <div class="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <label for="acc-palette-select" class="text-[13px] font-semibold text-[#F8FAFC] block">Paleta de cores</label>
                    <p class="text-[11px] text-[#94A3B8] mt-0.5">Escolha o esquema de cores mais confortável para seus olhos.</p>
                  </div>
                  <select
                    id="acc-palette-select"
                    onchange="prefs.palette=this.value; prefs.highContrast=false; savePrefs(); switchSettingsTab('acessibilidade');"
                    class="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs font-medium text-[#F8FAFC] outline-none focus:border-[#10B981] cursor-pointer"
                  >
                    <option value="padrao" ${prefs.palette === 'padrao' && !prefs.highContrast ? 'selected' : ''}>Padrão Claro</option>
                    <option value="escuro" ${prefs.palette === 'escuro' && !prefs.highContrast ? 'selected' : ''}>Modo Escuro</option>
                    <option value="suave" ${prefs.palette === 'suave' && !prefs.highContrast ? 'selected' : ''}>Verde Suave</option>
                    <option value="sepia" ${prefs.palette === 'sepia' && !prefs.highContrast ? 'selected' : ''}>Sépia Calmo</option>
                  </select>
                </div>

                <!-- Tamanho da fonte -->
                <div class="py-3.5 space-y-2.5">
                  <div class="flex items-center justify-between gap-2">
                    <div>
                      <label for="acc-font-range" class="text-[13px] font-semibold text-[#F8FAFC] block">Tamanho da fonte</label>
                      <p class="text-[11px] text-[#94A3B8] mt-0.5">Ajusta a escala dos textos em toda a interface.</p>
                    </div>
                    <span id="acc-font-scale-badge" class="px-2.5 py-0.5 rounded-md bg-[#1A1D24] border border-[#2A2F3A] font-mono text-xs font-bold text-[#34D399]">
                      ${Math.round(prefs.fontScale * 100)}%
                    </span>
                  </div>
                  <input
                    id="acc-font-range"
                    type="range"
                    min="0.85"
                    max="1.35"
                    step="0.05"
                    value="${prefs.fontScale}"
                    oninput="prefs.fontScale=Number(this.value); const b=document.getElementById('acc-font-scale-badge'); if(b) b.textContent=Math.round(this.value*100)+'%'; savePrefs();"
                    class="w-full h-1.5 rounded-lg appearance-none cursor-pointer bg-[#2A2F3A] accent-[#10B981]"
                  />
                </div>

                ${renderToggleSwitch(
                  'sw-high-contrast',
                  'Alto contraste',
                  'Aumenta a distinção entre textos, elementos e fundos.',
                  prefs.highContrast,
                  "toggleAccessibilityPref('highContrast')"
                )}

                ${renderToggleSwitch(
                  'sw-dyslexia',
                  'Fonte para dislexia',
                  'Utiliza uma tipografia alternativa (Lexend) para facilitar a leitura.',
                  prefs.dyslexiaFont,
                  "toggleAccessibilityPref('dyslexiaFont')"
                )}
              </div>
            </div>

            <!-- 2. Conforto Visual e Concentração -->
            <div class="space-y-2">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Conforto Visual e Concentração</h4>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] px-5 py-1 divide-y divide-[#2A2F3A]">
                ${renderToggleSwitch(
                  'sw-reading-ruler',
                  'Régua de leitura',
                  'Adiciona uma guia horizontal para acompanhar a linha durante a leitura.',
                  prefs.readingRuler,
                  "toggleAccessibilityPref('readingRuler')"
                )}

                ${renderToggleSwitch(
                  'sw-reading-mask',
                  'Máscara de foco',
                  'Destaca a área ativa e escurece o restante da tela para evitar distrações.',
                  prefs.readingMask,
                  "toggleAccessibilityPref('readingMask')"
                )}

                ${renderToggleSwitch(
                  'sw-calm-mode',
                  'Modo calmo (Sem animações)',
                  'Reduz transições e movimentos visuais para maior foco e conforto sensorial.',
                  prefs.calmMode,
                  "toggleAccessibilityPref('calmMode')"
                )}
              </div>
            </div>

            <!-- 3. Assistência e Leitura por Voz -->
            <div class="space-y-2">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Assistência e Leitura por Voz</h4>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] px-5 py-1 divide-y divide-[#2A2F3A]">
                ${renderToggleSwitch(
                  'sw-screen-reader',
                  'Leitor de interface por clique e foco',
                  'Retorno por áudio ao clicar ou navegar com Tab pelos elementos da tela.',
                  prefs.screenReaderAssist,
                  "toggleAccessibilityPref('screenReaderAssist')"
                )}

                ${renderToggleSwitch(
                  'sw-tts-auto',
                  'Leitura em voz alta automática (TTS)',
                  'Sintetiza em áudio as respostas do chat automaticamente.',
                  prefs.ttsEnabled,
                  "toggleAutoTtsPreference(!prefs.ttsEnabled); switchSettingsTab('acessibilidade');"
                )}
              </div>
            </div>

            <!-- 4. Acessibilidade Comunicacional -->
            <div class="space-y-2">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Acessibilidade Comunicacional</h4>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] px-5 py-1">
                ${renderToggleSwitch(
                  'sw-vlibras',
                  'Tradutor VLibras (Libras)',
                  'Exibe intérprete virtual de Língua Brasileira de Sinais na interface.',
                  prefs.vlibrasEnabled,
                  "toggleAccessibilityPref('vlibrasEnabled')"
                )}
              </div>
            </div>

            <!-- Rodapé com Restaurar padrões -->
            <div class="pt-1 flex items-center justify-between gap-3">
              <span class="text-[11px] text-[#64748B]">As alterações são salvas automaticamente.</span>
              <button
                type="button"
                onclick="resetAccessibilityPrefs()"
                class="min-h-[36px] px-4 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition"
              >
                Restaurar padrões
              </button>
            </div>
          </div>
        `;
                } else if (tab === 'ajuda') {
        area.innerHTML = `
          <div class="space-y-6 text-xs text-[#F8FAFC]">
            <!-- Cabeçalho -->
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 class="font-editorial text-2xl font-bold text-[#F8FAFC]">Ajuda e Dicionário</h3>
                <p class="text-[#94A3B8] mt-1">Encontre explicações, aprenda a utilizar as ferramentas e descubra tudo o que o Nexus pode fazer.</p>
              </div>
              <button type="button" onclick="closeSettings(); openTutorial();" class="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition">
                ${getLucideSvg('circle-play')}
                <span>Rever Tutorial Interativo</span>
              </button>
            </div>

            <!-- Barra de Pesquisa Inteligente -->
            <div class="relative">
              <span class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2">${getLucideSvg('search')}</span>
              <input
                id="help-search-input"
                type="text"
                oninput="filtrarAjudaEDicionario(this.value)"
                placeholder="O que você procura? Pesquise funcionalidades, termos ou dúvidas..."
                class="w-full rounded-xl border border-[#2A2F3A] bg-[#14171D] py-2.5 pl-10 pr-4 text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#10B981] outline-none"
              />
            </div>

            <!-- VISÃO 1: Tela Principal (6 Categorias + Dicionário Nexus) -->
            <div id="help-home-view" class="space-y-6">
              <div>
                <h4 class="mb-3 text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Central de Conhecimento</h4>
                <div id="help-categories-grid" class="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
              </div>

              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    ${getLucideSvg('book-text')}
                    <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#F8FAFC]">Dicionário Nexus</h4>
                  </div>
                  <button type="button" onclick="abrirDicionario('Todos')" class="text-[11px] font-semibold text-[#34D399] hover:underline">
                    Ver glossário completo
                  </button>
                </div>
                <p class="text-[11px] text-[#94A3B8]">Consulte rapidamente termos técnicos utilizados no aplicativo.</p>
                <div id="dictionary-pills-preview" class="flex flex-wrap gap-2 pt-1"></div>
              </div>
            </div>

            <!-- VISÃO 2: Artigos e Tutoriais da Categoria Selecionada -->
            <div id="help-category-view" class="hidden space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <button type="button" onclick="voltarParaAjudaHome()" class="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition">
                    ${getLucideSvg('arrow-left')}
                    <span>Voltar</span>
                  </button>
                  <div id="help-category-header" class="flex items-center gap-3"></div>
                </div>
              </div>
              <div id="help-articles-list" class="space-y-3"></div>
            </div>

            <!-- VISÃO 3: Tela Separada do Dicionário Nexus -->
            <div id="help-dictionary-view" class="hidden space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <button type="button" onclick="voltarParaAjudaHome()" class="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition">
                    ${getLucideSvg('arrow-left')}
                    <span>Voltar</span>
                  </button>
                  <div>
                    <div class="flex items-center gap-2">
                      ${getLucideSvg('book-text')}
                      <h4 class="text-sm font-bold text-[#F8FAFC]">Dicionário Nexus — Glossário Técnico</h4>
                    </div>
                    <p class="text-[11px] text-[#94A3B8]">Consulte o significado e a aplicação de termos técnicos no aplicativo.</p>
                  </div>
                </div>
              </div>

              <div id="dictionary-filter-pills" class="flex flex-wrap gap-2"></div>
              <div id="dictionary-cards-grid" class="grid grid-cols-1 md:grid-cols-2 gap-3.5"></div>
            </div>

            <!-- Rodapé separado -->
            <div class="border-t border-[#2A2F3A] pt-4">
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-2.5 text-[11px] text-[#94A3B8]">
                  ${getLucideSvg('circle-help')}
                  <span>Ainda precisa de ajuda? Consulte as perguntas frequentes ou envie feedback.</span>
                </div>
                <button type="button" onclick="closeSettings(); goToLanding(); setTimeout(() => document.getElementById('landing-faq-list')?.scrollIntoView({ behavior: 'smooth' }), 150);" class="min-h-[34px] px-3.5 py-1.5 rounded-xl border border-[#10B981]/40 bg-[#172B27] hover:bg-[#10B981] text-[#34D399] hover:text-[#0F1115] text-xs font-bold transition">
                  Ver FAQ
                </button>
              </div>
            </div>
          </div>
        `;
        inicializarAjudaEDicionario();
           } else if (tab === 'privacidade') {
        const isServerAuth = Boolean(serverAuthenticatedUser);
        const allowOptionalCookies = prefs.cookieConsent !== 'essential';
        const hasCustomAcc = Boolean(
          prefs.highContrast ||
          prefs.dyslexiaFont ||
          prefs.readingRuler ||
          prefs.readingMask ||
          prefs.calmMode ||
          prefs.ttsEnabled ||
          prefs.screenReaderAssist ||
          prefs.vlibrasEnabled ||
          prefs.fontScale !== 1
        );

        const renderPrivacySwitch = (id, label, checked, onClickCode) => `
          <div class="py-2.5 flex items-center justify-between gap-3">
            <label for="${id}" class="text-[11px] font-medium text-[#F8FAFC] cursor-pointer leading-snug">${label}</label>
            <button
              id="${id}"
              type="button"
              role="switch"
              aria-checked="${checked}"
              aria-label="${label}"
              onclick="${onClickCode}"
              class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#10B981] ${
                checked ? 'bg-[#10B981]' : 'bg-[#2A2F3A] hover:bg-[#343B49]'
              }"
            >
              <span
                aria-hidden="true"
                class="pointer-events-none inline-block h-4 w-4 transform rounded-full shadow transition duration-200 ${
                  checked ? 'translate-x-4 bg-white' : 'translate-x-0 bg-[#CBD5E1]'
                }"
              ></span>
            </button>
          </div>
        `;

        area.innerHTML = `
          <div class="space-y-6 text-xs text-[#F8FAFC]">
            <!-- Cabeçalho -->
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 class="font-editorial text-2xl font-bold text-[#F8FAFC]">Privacidade e Preferências</h3>
                <p class="text-[#94A3B8] mt-1">Entenda quais dados o Nexus utiliza, onde são armazenados e exerça seus direitos LGPD.</p>
              </div>
              <button
                type="button"
                onclick="closeSettings(); openPrivacyPolicyModal();"
                class="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition"
              >
                ${getLucideSvg('file-text')}
                <span>Política Completa</span>
              </button>
            </div>

            <!-- SEÇÃO 1: Visão Geral da Proteção -->
            <div class="space-y-2.5">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Visão Geral da Proteção</h4>
              <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div class="space-y-1">
                  <div class="flex items-center gap-2">
                    <span class="h-2 w-2 rounded-full bg-[#10B981]"></span>
                    <span class="text-[11px] font-bold text-[#F8FAFC]">Sessão autenticada</span>
                  </div>
                  <p class="text-[11px] text-[#94A3B8] pl-4">${isServerAuth ? 'Protegida (HttpOnly + CSRF)' : 'Local (PBKDF2 600k)'}</p>
                </div>

                <div class="space-y-1">
                  <div class="flex items-center gap-2">
                    <span class="h-2 w-2 rounded-full bg-[#10B981]"></span>
                    <span class="text-[11px] font-bold text-[#F8FAFC]">Armazenamento</span>
                  </div>
                  <p class="text-[11px] text-[#94A3B8] pl-4">${isServerAuth ? 'Neon PostgreSQL + Local' : 'LocalStorage (Navegador)'}</p>
                </div>

                <div class="space-y-1">
                  <div class="flex items-center gap-2">
                    <span class="h-2 w-2 rounded-full bg-[#10B981]"></span>
                    <span class="text-[11px] font-bold text-[#F8FAFC]">Publicidade</span>
                  </div>
                  <p class="text-[11px] text-[#94A3B8] pl-4">Não utilizada</p>
                </div>

                <div class="space-y-1">
                  <div class="flex items-center gap-2">
                    <span class="h-2 w-2 rounded-full bg-[#10B981]"></span>
                    <span class="text-[11px] font-bold text-[#F8FAFC]">Governança IA</span>
                  </div>
                  <p class="text-[11px] text-[#94A3B8] pl-4">Autorização explícita</p>
                </div>
              </div>
            </div>

            <!-- SEÇÃO 2: Categorias de Dados & Armazenamento -->
            <div class="space-y-2.5">
              <div class="flex items-center justify-between">
                <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Categorias de Dados & Armazenamento</h4>
                <span class="text-[10px] text-[#64748B]">Clique em "Ver detalhes" para inspecionar</span>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <!-- Card Conta -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex items-start gap-3.5">
                  <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                    ${getLucideSvg('user-check')}
                  </div>
                  <div class="space-y-1 min-w-0 flex-1">
                    <h5 class="text-sm font-bold text-[#F8FAFC]">Conta & Autenticação</h5>
                    <p class="text-[11px] text-[#94A3B8] leading-relaxed">Nome, e-mail e sessão criptografada (Servidor Neon / Local).</p>
                    <button type="button" onclick="mostrarDetalhesCategoriaPrivacidade('conta')" class="pt-0.5 text-[11px] font-semibold text-[#34D399] hover:underline">
                      Ver detalhes
                    </button>
                  </div>
                </div>

                <!-- Card Rotina -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex items-start gap-3.5">
                  <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                    ${getLucideSvg('calendar-check')}
                  </div>
                  <div class="space-y-1 min-w-0 flex-1">
                    <h5 class="text-sm font-bold text-[#F8FAFC]">Rotina & Produtividade</h5>
                    <p class="text-[11px] text-[#94A3B8] leading-relaxed">Hábitos, tarefas, projetos e conversas (Servidor + Local).</p>
                    <button type="button" onclick="mostrarDetalhesCategoriaPrivacidade('rotina')" class="pt-0.5 text-[11px] font-semibold text-[#34D399] hover:underline">
                      Ver detalhes
                    </button>
                  </div>
                </div>

                <!-- Card Financeiro -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex items-start gap-3.5">
                  <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                    ${getLucideSvg('credit-card')}
                  </div>
                  <div class="space-y-1 min-w-0 flex-1">
                    <h5 class="text-sm font-bold text-[#F8FAFC]">Financeiro</h5>
                    <p class="text-[11px] text-[#94A3B8] leading-relaxed">Lançamentos e limites restritos à sua conta (Armazenamento Local).</p>
                    <button type="button" onclick="mostrarDetalhesCategoriaPrivacidade('financeiro')" class="pt-0.5 text-[11px] font-semibold text-[#34D399] hover:underline">
                      Ver detalhes
                    </button>
                  </div>
                </div>

                <!-- Card Saúde -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 flex items-start gap-3.5">
                  <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                    ${getLucideSvg('heart-pulse')}
                  </div>
                  <div class="space-y-1 min-w-0 flex-1">
                    <h5 class="text-sm font-bold text-[#F8FAFC]">Saúde & Bem-estar</h5>
                    <p class="text-[11px] text-[#94A3B8] leading-relaxed">Alérgenos e dores sob consentimento específico (LGPD Art. 11).</p>
                    <button type="button" onclick="mostrarDetalhesCategoriaPrivacidade('saude')" class="pt-0.5 text-[11px] font-semibold text-[#34D399] hover:underline">
                      Ver detalhes
                    </button>
                  </div>
                </div>
              </div>

              <!-- Painel expansível com detalhes reais da categoria selecionada -->
              <div id="privacy-category-detail-box" class="hidden rounded-2xl border border-[#10B981]/40 bg-[#14171D] p-4 space-y-2"></div>
            </div>

            <!-- SEÇÃO 3: Integrações & Cookies -->
            <div class="space-y-2.5">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Integrações & Armazenamento Local</h4>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <!-- Agente Gemini & Documentos -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 space-y-3">
                  <div class="flex items-center gap-2.5">
                    <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                      ${getLucideSvg('message-square-text')}
                    </div>
                    <h5 class="text-sm font-bold text-[#F8FAFC]">Agente Gemini & Documentos</h5>
                  </div>
                  <ul class="space-y-1.5 text-[11px] text-[#94A3B8] leading-relaxed">
                    <li>• Apenas o contexto mínimo da conversa é enviado ao servidor para gerar respostas.</li>
                    <li>• Arquivos PDF, DOCX e TXT têm o texto extraído localmente no seu navegador antes do envio.</li>
                    <li>• Alterações na rotina exigem sua autorização explícita no cartão de confirmação.</li>
                  </ul>
                </div>

                <!-- Cookies & Armazenamento Local -->
                <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 space-y-2">
                  <div class="flex items-center gap-2.5 mb-1">
                    <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                      ${getLucideSvg('database')}
                    </div>
                    <h5 class="text-sm font-bold text-[#F8FAFC]">Cookies & Preferências</h5>
                  </div>

                  <div class="divide-y divide-[#2A2F3A]">
                    <div class="py-2.5 flex items-center justify-between gap-2">
                      <span class="text-[11px] font-medium text-[#F8FAFC]">Cookies essenciais (Sessão & CSRF)</span>
                      <span class="rounded-md bg-[#172B27] px-2 py-0.5 text-[10px] font-semibold text-[#34D399] shrink-0">Sempre ativo</span>
                    </div>

                    ${renderPrivacySwitch(
                      'priv-sw-optional',
                      'Preferências de interface e tema',
                      allowOptionalCookies,
                      "alternarPreferenciaCookiePrivacidade()"
                    )}

                    ${renderPrivacySwitch(
                      'priv-sw-acc',
                      'Preferências de acessibilidade',
                      hasCustomAcc,
                      "alternarAcessibilidadeRapidaPrivacidade()"
                    )}
                  </div>
                </div>
              </div>
            </div>

            <!-- SEÇÃO 4: Seus Direitos LGPD (Art. 18) -->
            <div class="space-y-2.5">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Seus Direitos LGPD (Art. 18)</h4>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  type="button"
                  onclick="switchSettingsTab('conta')"
                  class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-3.5 flex flex-col items-center justify-center gap-2 text-center transition"
                >
                  ${getLucideSvg('eye')}
                  <span class="text-xs font-semibold text-[#F8FAFC]">Acessar dados</span>
                </button>

                <button
                  type="button"
                  onclick="exportUserBackupJSON()"
                  class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-3.5 flex flex-col items-center justify-center gap-2 text-center transition"
                >
                  ${getLucideSvg('download')}
                  <span class="text-xs font-semibold text-[#F8FAFC]">Exportar JSON</span>
                </button>

                <button
                  type="button"
                  onclick="switchSettingsTab('conta'); setTimeout(() => editCurrentUserNamePrompt(), 120);"
                  class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-3.5 flex flex-col items-center justify-center gap-2 text-center transition"
                >
                  ${getLucideSvg('pencil')}
                  <span class="text-xs font-semibold text-[#F8FAFC]">Corrigir dados</span>
                </button>

                <button
                  type="button"
                  onclick="openDeleteAccountModal(event)"
                  class="rounded-2xl border border-red-500/30 bg-red-950/15 hover:border-red-500 p-3.5 flex flex-col items-center justify-center gap-2 text-center transition"
                >
                  ${getLucideSvg('trash-2')}
                  <span class="text-xs font-semibold text-red-300">Excluir conta</span>
                </button>
              </div>
            </div>
          </div>
        `;
            } else {
        area.innerHTML = `
          <div class="space-y-6 text-xs text-[#F8FAFC]">
            <!-- Cabeçalho -->
            <div class="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 class="font-editorial text-2xl font-bold text-[#F8FAFC]">LGPD e Termos de Uso</h3>
                <p class="text-[#94A3B8] mt-1">Central jurídica: conheça seus direitos legais, condições de uso dos módulos e limites de responsabilidade.</p>
              </div>
              <button
                type="button"
                onclick="closeSettings(); openPrivacyPolicyModal();"
                class="inline-flex items-center gap-2 min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] text-xs font-semibold text-[#F8FAFC] transition"
              >
                ${getLucideSvg('file-text')}
                <span>Política de Privacidade</span>
              </button>
            </div>

            <!-- BLOCO 1: Proteção de Dados e Transparência -->
            <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-4">
              <div class="flex items-start gap-3.5">
                <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                  ${getLucideSvg('scale')}
                </div>
                <div class="space-y-1">
                  <h4 class="text-sm font-bold text-[#F8FAFC]">Proteção de dados e transparência</h4>
                  <p class="text-[11px] text-[#94A3B8] leading-relaxed">
                    O Nexus foi desenvolvido para oferecer uma experiência personalizada de organização e produtividade, respeitando a privacidade, a autonomia e os direitos dos usuários previstos na Lei Geral de Proteção de Dados (Lei nº 13.709/2018).
                  </p>
                </div>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 border-t border-[#2A2F3A]">
                <div class="pt-2 space-y-1">
                  <span class="text-[11px] font-bold text-[#34D399] block">Proteção de dados</span>
                  <p class="text-[11px] text-[#94A3B8] leading-snug">Informações protegidas por medidas técnicas de segurança e controle de acesso.</p>
                </div>
                <div class="pt-2 space-y-1">
                  <span class="text-[11px] font-bold text-[#34D399] block">Controle do usuário</span>
                  <p class="text-[11px] text-[#94A3B8] leading-snug">Possibilidade de consultar, exportar e gerenciar dados pessoais na conta.</p>
                </div>
                <div class="pt-2 space-y-1">
                  <span class="text-[11px] font-bold text-[#34D399] block">Transparência</span>
                  <p class="text-[11px] text-[#94A3B8] leading-snug">Informações claras sobre coleta, armazenamento e finalidade de uso.</p>
                </div>
                <div class="pt-2 space-y-1">
                  <span class="text-[11px] font-bold text-[#34D399] block">Privacidade</span>
                  <p class="text-[11px] text-[#94A3B8] leading-snug">Tratamento limitado às finalidades informadas, sem publicidade comportamental.</p>
                </div>
              </div>
            </div>

            <!-- BLOCO 2: Seus Direitos segundo a LGPD (Arts. 17, 18 e 20) -->
            <div class="space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Seus Direitos segundo a LGPD (Arts. 17, 18 e 20)</h4>
                <span class="text-[10px] text-[#64748B]">Clique em "Saiba mais" para ver como exercer</span>
              </div>

              <div id="lgpd-rights-grid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"></div>
              <div id="lgpd-right-detail-box" class="hidden rounded-2xl border border-[#10B981]/40 bg-[#14171D] p-4 space-y-2"></div>
            </div>

            <!-- BLOCO 3: Termos de Utilização dos Módulos do Nexus -->
            <div class="space-y-2.5">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Termos de Utilização dos Módulos</h4>
              <div id="lgpd-modules-accordion" class="space-y-2.5"></div>
            </div>

            <!-- BLOCO 4: Tratamento de Dados Pessoais Sensíveis (Art. 11) -->
            <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-5 space-y-3">
              <div class="flex items-center gap-3">
                <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
                  ${getLucideSvg('heart-pulse')}
                </div>
                <div>
                  <h4 class="text-sm font-bold text-[#F8FAFC]">Tratamento de Dados Pessoais Sensíveis (LGPD Art. 11)</h4>
                  <p class="text-[11px] text-[#94A3B8]">Informações relacionadas à saúde, medidas corporais, dores e restrições alimentares.</p>
                </div>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-[#94A3B8] leading-relaxed pt-1">
                <div class="rounded-xl border border-[#2A2F3A] bg-[#1A1D24]/60 p-3.5 space-y-1">
                  <p class="font-bold text-[#F8FAFC]">Quais dados e por que são utilizados</p>
                  <p>Incluem restrições alimentares, alérgenos, condições clínicas informadas e dores articulares. São utilizados exclusivamente para adaptar sugestões educativas de treino e alimentação às suas restrições.</p>
                </div>
                <div class="rounded-xl border border-[#2A2F3A] bg-[#1A1D24]/60 p-3.5 space-y-1">
                  <p class="font-bold text-[#F8FAFC]">Bases legais e exercício de direitos</p>
                  <p>No Nexus, o preenchimento desses dados ocorre mediante consentimento específico e destacado (Art. 11, I), observadas também as demais hipóteses legais previstas na legislação. Você pode remover esses registros a qualquer momento na Agenda de Rotina.</p>
                </div>
              </div>
            </div>

            <!-- BLOCO 5: Documentos e Políticas -->
            <div class="space-y-2.5">
              <h4 class="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Documentos e Políticas</h4>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <button type="button" onclick="closeSettings(); openPrivacyPolicyModal();" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-1.5 transition">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-[#F8FAFC]">Política de Privacidade</span>
                    ${getLucideSvg('external-link')}
                  </div>
                  <p class="text-[11px] text-[#94A3B8]">Como os dados pessoais são coletados, armazenados e protegidos.</p>
                </button>

                <button type="button" onclick="abrirDocumentoJuridicoResumo('termos')" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-1.5 transition">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-[#F8FAFC]">Termos de Uso</span>
                    ${getLucideSvg('file-text')}
                  </div>
                  <p class="text-[11px] text-[#94A3B8]">Regras gerais, licença de uso e conduta na plataforma.</p>
                </button>

                <button type="button" onclick="closeSettings(); openPrivacyPolicyModal('cookies');" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-1.5 transition">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-[#F8FAFC]">Política de Cookies</span>
                    ${getLucideSvg('external-link')}
                  </div>
                  <p class="text-[11px] text-[#94A3B8]">Utilização de cookies de sessão, CSRF e armazenamento local.</p>
                </button>

                <button type="button" onclick="abrirDocumentoJuridicoResumo('sensiveis')" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-1.5 transition">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-[#F8FAFC]">Diretrizes de Dados Sensíveis</span>
                    ${getLucideSvg('heart-pulse')}
                  </div>
                  <p class="text-[11px] text-[#94A3B8]">Critérios de segurança para registros de treino e nutrição.</p>
                </button>

                <button type="button" onclick="abrirDocumentoJuridicoResumo('seguranca')" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-1.5 transition">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-[#F8FAFC]">Práticas de Segurança</span>
                    ${getLucideSvg('lock')}
                  </div>
                  <p class="text-[11px] text-[#94A3B8]">Criptografia PBKDF2, sessões HttpOnly e controle de acesso.</p>
                </button>

                <button type="button" onclick="abrirDocumentoJuridicoResumo('ia')" class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981] p-4 text-left space-y-1.5 transition">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-[#F8FAFC]">Uso de Inteligência Artificial</span>
                    ${getLucideSvg('message-square-text')}
                  </div>
                  <p class="text-[11px] text-[#94A3B8]">Processamento com Gemini, Function Calling e supervisão humana.</p>
                </button>
              </div>

              <div id="lgpd-doc-reader-box" class="hidden rounded-2xl border border-[#10B981]/40 bg-[#14171D] p-4 space-y-2"></div>
            </div>

            <!-- BLOCO 6: Responsabilidade e Limitações -->
            <div class="rounded-2xl border border-amber-500/30 bg-amber-950/10 p-5 space-y-3">
              <div class="flex items-center gap-3">
                <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15">
                  ${getLucideSvg('alert-triangle')}
                </div>
                <div>
                  <h4 class="text-sm font-bold text-[#F8FAFC]">Responsabilidade e Limitações do Serviço</h4>
                  <p class="text-[11px] text-[#94A3B8]">Leia com atenção antes de tomar decisões baseadas nas ferramentas do aplicativo.</p>
                </div>
              </div>

              <ul class="space-y-1.5 text-[11px] text-[#CBD5E1] leading-relaxed pl-1">
                <li>• <strong>Saúde e Bem-estar:</strong> O Nexus não substitui médicos, psicólogos, nutricionistas (CRN) ou profissionais de Educação Física (CREF).</li>
                <li>• <strong>Inteligência Artificial:</strong> As respostas do Agente Gemini são automatizadas e podem apresentar imprecisões ou informações incompletas.</li>
                <li>• <strong>Controle Financeiro:</strong> O usuário deve conferir todos os valores, faturas e limites cadastrados; o sistema não substitui orientação financeira ou contábil.</li>
                <li>• <strong>Autonomia e Veracidade:</strong> Recomendações automatizadas não constituem decisões profissionais, sendo o usuário responsável pela exatidão das informações inseridas.</li>
              </ul>
            </div>
          </div>
        `;
        inicializarCentralJuridicaLgpd();
      }
    }

           function markAgentSettingsDirty() {
      agentSettingsDirty = true;
      const footerEl = document.getElementById('agent-footer-sync-status');
      const topEl = document.getElementById('agent-top-sync-status');
      if (footerEl) {
        footerEl.textContent = '● Alterações não salvas';
        footerEl.className = 'text-[11px] font-medium text-amber-400';
      }
      if (topEl) {
        topEl.textContent = 'Alterações pendentes';
        topEl.className = 'text-xs font-semibold text-amber-400';
      }
    }

    function toggleAgentContextPref(key) {
      const currentVal = backendConfig[key] !== false;
      backendConfig[key] = !currentVal;
      saveBackendConfig(backendConfig);
      agentSettingsDirty = false;
      switchSettingsTab('ia');
    }

    function resetAgentSettingsDefaults() {
      saveBackendConfig({ ...DEFAULT_BACKEND_CONFIG });
      agentSettingsDirty = false;
      switchSettingsTab('ia');
      showToast('Preferências do Agente Gemini restauradas ao padrão.', null, 'info');
    }

    function saveGeminiSettingsForm(e) {
      e.preventDefault();
      saveBackendConfig({
        ...backendConfig,
        chatEndpoint: '/api/chat',
        inviteCode: '',
        model: document.getElementById('cfg-model')?.value || 'gemini-3.5-flash-lite',
        detailLevel: document.getElementById('cfg-detail')?.value || 'equilibrado',
        tone: document.getElementById('cfg-tone')?.value || 'natural',
        responseFormat: document.getElementById('cfg-format')?.value || 'organizado'
      });
      localStorage.removeItem('nexus_invite_code');
      agentSettingsDirty = false;
      switchSettingsTab('ia');
      showToast('Preferências do Agente Gemini salvas!', null, 'success');
    }

    function toggleAutoTtsPreference(enabled) {
      prefs.ttsEnabled = Boolean(enabled);
      savePrefs();
      if (!('speechSynthesis' in window)) {
        showToast('Seu navegador não suporta síntese de voz.', null, 'warning');
        return;
      }
      window.speechSynthesis.cancel();
      if (prefs.ttsEnabled) {
        const utter = new SpeechSynthesisUtterance('Leitura em voz alta automática ativada. As respostas do chat serão lidas automaticamente.');
        utter.lang = 'pt-BR';
        utter.rate = 1.03;
        window.speechSynthesis.speak(utter);
        showToast('Leitura automática ativada!', null, 'success');
      } else {
        showToast('Leitura automática desativada.', null, 'info');
      }
    }

        function toggleAccessibilityPref(key) {
      prefs[key] = !prefs[key];
      if (key === 'highContrast' && prefs.highContrast) {
        // Evita conflito visual ao ativar alto contraste
      }
      savePrefs();
      if (key === 'screenReaderAssist' && prefs.screenReaderAssist) {
        speakInterfaceElement('Leitor de interface ativado. Clique ou navegue com Tab para ouvir cada elemento.');
      }
      switchSettingsTab('acessibilidade');
    }

    function resetAccessibilityPrefs() {
      const keepConsent = prefs.cookieConsent;
      prefs = { ...DEFAULT_PREFS, cookieConsent: keepConsent };
      savePrefs();
      switchSettingsTab('acessibilidade');
      showToast('Configurações de acessibilidade restauradas para o padrão.', null, 'info');
    }

    // =========================================================================
    // 16. FATURAS DO CARTÃO (IMPLEMENTAÇÃO DO SEGUNDO ARQUIVO)
    // =========================================================================
    let financeData = loadFinanceData();

    const KNOWN_BRANDS = [
      {
        key: 'netflix',
        name: 'Netflix',
        cat: 'Assinaturas',
        bg: '#000000',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><path fill="#B1060F" d="M6 2h4v20H6z"/><path fill="#B1060F" d="M14 2h4v20h-4z"/><path fill="#E50914" d="M6 2h4l8 20h-4z"/></svg>`
      },
      {
        key: 'spotify',
        name: 'Spotify',
        cat: 'Assinaturas',
        bg: '#191414',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#1DB954"/><path fill="none" stroke="#191414" stroke-width="1.8" stroke-linecap="round" d="M7.2 9.4c3.3-1 6.9-.8 9.9.7M7.8 12.6c2.7-.8 5.7-.6 8.2.6M8.5 15.6c2.1-.6 4.4-.5 6.4.5"/></svg>`
      },
      {
        key: 'prime',
        name: 'Amazon Prime',
        cat: 'Assinaturas',
        bg: '#00A8E1',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="13" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="6.5">prime</text><path fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" d="M6.5 16c3.2 2 7.8 2 11 0"/><path fill="#FFFFFF" d="M16.8 15.2l1.8.4-.7 1.7z"/></svg>`
      },
      {
        key: 'disney',
        name: 'Disney+',
        cat: 'Assinaturas',
        bg: '#113CCF',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><path fill="none" stroke="#67E8F9" stroke-width="1.5" stroke-linecap="round" d="M4.5 12.5c3-4.8 10.2-6 14.5-2"/><path fill="#FFFFFF" d="M16 11.2h1.6V9.6h1.2v1.6h1.6v1.2h-1.6V14h-1.2v-1.6H16z"/><text x="9.5" y="16.5" text-anchor="middle" fill="#FFFFFF" font-family="Georgia, serif" font-weight="700" font-size="9">D</text></svg>`
      },
      {
        key: 'youtube',
        name: 'YouTube Premium',
        cat: 'Assinaturas',
        bg: '#FFFFFF',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><rect x="2.5" y="5.5" width="19" height="13" rx="4" fill="#FF0000"/><path fill="#FFFFFF" d="M10 9.2l5.2 2.8-5.2 2.8z"/></svg>`
      },
      {
        key: 'ifood',
        name: 'iFood',
        cat: 'Restaurantes',
        bg: '#EA1D2C',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="12.2" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="6.4">ifood</text><path fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" d="M7.5 15.2c2.5 1.8 6.5 1.8 9 0"/><path fill="#FFFFFF" d="M15.8 14.4l1.6.5-.6 1.5z"/></svg>`
      },
      {
        key: 'uber',
        name: 'Uber',
        cat: 'Transporte',
        bg: '#000000',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="700" font-size="6.8" letter-spacing="-0.2">Uber</text></svg>`
      },
      {
        key: 'mercado',
        name: 'Mercado',
        cat: 'Mercado',
        bg: '#10B981',
        svg: `<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.5L22 7H6"/></svg>`
      },
      {
        key: 'mercado livre',
        aliases: ['mercadolivre', 'meli', 'ml'],
        name: 'Mercado Livre',
        cat: 'Outros',
        bg: '#FFE600',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><ellipse cx="12" cy="12" rx="9" ry="6.5" fill="none" stroke="#2D3277" stroke-width="1.8"/><text x="12" y="14.2" text-anchor="middle" fill="#2D3277" font-family="Arial, sans-serif" font-weight="800" font-size="6">ML</text></svg>`
      },
      {
        key: 'amazon',
        aliases: ['amzn'],
        name: 'Amazon',
        cat: 'Outros',
        bg: '#232F3E',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="13.5" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="9">a</text><path fill="none" stroke="#FF9900" stroke-width="1.8" stroke-linecap="round" d="M6.5 16.5c3.2 2 7.8 2 11 0"/><path fill="#FF9900" d="M16.8 15.6l1.8.4-.7 1.7z"/></svg>`
      },
      {
        key: 'shopee',
        name: 'Shopee',
        cat: 'Roupas',
        bg: '#EE4D2D',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><path fill="none" stroke="#FFFFFF" stroke-width="1.6" d="M8.5 8.5a3.5 3.5 0 0 1 7 0"/><rect x="5.5" y="8.5" width="13" height="11" rx="2" fill="none" stroke="#FFFFFF" stroke-width="1.6"/><text x="12" y="16.8" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="8">S</text></svg>`
      },
      {
        key: 'shein',
        name: 'Shein',
        cat: 'Roupas',
        bg: '#000000',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14.5" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="700" font-size="5.5" letter-spacing="0.5">SHEIN</text></svg>`
      },
      {
        key: 'magalu',
        aliases: ['magazine luiza'],
        name: 'Magalu',
        cat: 'Outros',
        bg: '#0086FF',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14.5" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="8">M</text><path fill="none" stroke="#FFE600" stroke-width="1.6" stroke-linecap="round" d="M6.5 17.2h11"/></svg>`
      },
      {
        key: 'aliexpress',
        aliases: ['ali express'],
        name: 'AliExpress',
        cat: 'Outros',
        bg: '#FF4747',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14.5" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="6.8">Ali</text></svg>`
      },
      {
        key: 'hbo',
        aliases: ['max', 'hbo max'],
        name: 'Max / HBO',
        cat: 'Assinaturas',
        bg: '#002BE7',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14.2" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="6.5">max</text></svg>`
      },
      {
        key: 'globoplay',
        aliases: ['globo'],
        name: 'Globoplay',
        cat: 'Assinaturas',
        bg: '#FF3D00',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="none" stroke="#FFFFFF" stroke-width="1.8"/><path fill="#FFFFFF" d="M10.5 9l4.5 3-4.5 3z"/></svg>`
      },
      {
        key: 'apple',
        aliases: ['icloud', 'app store', 'apple music', 'apple tv'],
        name: 'Apple / iCloud',
        cat: 'Assinaturas',
        bg: '#18181B',
        svg: `<svg viewBox="0 0 24 24" class="w-5 h-5" aria-hidden="true"><path fill="#FFFFFF" d="M16.4 12.6c0-2 1.6-3 1.7-3-.9-1.4-2.4-1.6-2.9-1.6-1.2-.1-2.4.7-3 .7-.6 0-1.6-.7-2.6-.7-1.3 0-2.6.8-3.3 2-1.4 2.4-.4 6 1 8 .7 1 1.5 2.1 2.5 2 1 0 1.4-.6 2.6-.6 1.2 0 1.5.6 2.6.6 1.1 0 1.8-1 2.4-2 .8-1.1 1.1-2.2 1.1-2.2 0-.1-2.1-.8-2.1-3.2zM14.5 6.8c.5-.7.9-1.6.8-2.6-.8 0-1.8.5-2.3 1.2-.5.6-.9 1.5-.8 2.5.9.1 1.8-.4 2.3-1.1z"/></svg>`
      },
      {
        key: 'google',
        aliases: ['google one', 'play store', 'google cloud'],
        name: 'Google / One',
        cat: 'Assinaturas',
        bg: '#FFFFFF',
        svg: `<svg viewBox="0 0 24 24" class="w-5 h-5" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4c-.2 1.2-.9 2.3-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.9-1.8-5.7-4.2H3v2.6C4.6 19.7 8 22 12 22z"/><path fill="#FBBC05" d="M6.3 13.9c-.2-.6-.3-1.2-.3-1.9s.1-1.3.3-1.9V7.5H3C2.4 8.9 2 10.4 2 12s.4 3.1 1 4.5l3.3-2.6z"/><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.9C17 2.9 14.7 2 12 2 8 2 4.6 4.3 3 7.5l3.3 2.6c.8-2.4 3.1-4.2 5.7-4.2z"/></svg>`
      },
      {
        key: '99',
        aliases: ['99app', '99 food', '99pop'],
        name: '99',
        cat: 'Transporte',
        bg: '#FFCA00',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="15.2" text-anchor="middle" fill="#18181B" font-family="Arial, sans-serif" font-weight="900" font-size="9.5">99</text></svg>`
      },
      {
        key: 'rappi',
        name: 'Rappi',
        cat: 'Restaurantes',
        bg: '#FF441F',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14.2" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="6">Rappi</text></svg>`
      },
      {
        key: 'steam',
        name: 'Steam',
        cat: 'Assinaturas',
        bg: '#171A21',
        svg: `<svg viewBox="0 0 24 24" class="w-5 h-5" aria-hidden="true"><circle cx="15" cy="9" r="3.5" fill="none" stroke="#66C0F4" stroke-width="1.8"/><circle cx="8" cy="15.5" r="2.2" fill="#66C0F4"/><line x1="9.6" y1="14" x2="12.6" y2="11.2" stroke="#66C0F4" stroke-width="1.8"/></svg>`
      },
      {
        key: 'playstation',
        aliases: ['psn', 'ps plus', 'sony'],
        name: 'PlayStation',
        cat: 'Assinaturas',
        bg: '#003791',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14.8" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="7.5">PS</text></svg>`
      },
      {
        key: 'xbox',
        aliases: ['game pass', 'microsoft'],
        name: 'Xbox / Game Pass',
        cat: 'Assinaturas',
        bg: '#107C10',
        svg: `<svg viewBox="0 0 24 24" class="w-5 h-5" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="#FFFFFF" stroke-width="1.8"/><path d="M8 8l8 8M16 8l-8 8" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/></svg>`
      },
      {
        key: 'wellhub',
        aliases: ['gympass'],
        name: 'Wellhub / Gympass',
        cat: 'Esporte',
        bg: '#FF5A5F',
        svg: `<svg viewBox="0 0 24 24" class="w-6 h-6" aria-hidden="true"><text x="12" y="14.8" text-anchor="middle" fill="#FFFFFF" font-family="Arial, sans-serif" font-weight="800" font-size="7.5">W</text></svg>`
      },
      {
        key: 'academia',
        aliases: ['smart fit', 'smartfit', 'bluefit'],
        name: 'Academia / Esporte',
        cat: 'Esporte',
        bg: '#F97316',
        svg: `<svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3.5 9v6"/><path d="M20.5 9v6"/><path d="M6.5 12h11"/></svg>`
      }
    ];

    const CATEGORY_META = {
      Mercado: { icon: '🛒', color: 'bg-emerald-50 text-emerald-700' },
      Restaurantes: { icon: '🍽️', color: 'bg-rose-50 text-rose-700' },
      Roupas: { icon: '👕', color: 'bg-violet-50 text-violet-700' },
      Transporte: { icon: '🚗', color: 'bg-blue-50 text-blue-700' },
      Esporte: { icon: '⚽', color: 'bg-amber-50 text-amber-700' },
      Assinaturas: { icon: '📺', color: 'bg-orange-50 text-orange-700' },
      Outros: { icon: '💳', color: 'bg-zinc-100 text-zinc-700' }
    };

     function getFinanceStorageKeyForCurrentUser() {
      const email = getActiveSessionEmail();
      return email ? `${STORAGE_KEY_FIN}_${email}` : STORAGE_KEY_FIN;
    }

    function loadFinanceData() {
      try {
        const key = getFinanceStorageKeyForCurrentUser();
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        if (parsed && Array.isArray(parsed.transactions)) return parsed;
      } catch {}
      return {
        monthlyBudget: 2000,
        card: null,
        transactions: []
      };
    }

   function saveFinanceData() {
      const key = getFinanceStorageKeyForCurrentUser();
      localStorage.setItem(key, JSON.stringify(financeData));
    }

    function detectBrandFromText(text) {
      const q = (text || '').toLowerCase();
      return KNOWN_BRANDS.find(b => {
        if (q.includes(b.key)) return true;
        if (Array.isArray(b.aliases) && b.aliases.some(a => q.includes(a))) return true;
        return false;
      }) || null;
    }

    function onExpenseNameInput(val) {
      const brand = detectBrandFromText(val);
      const preview = document.getElementById('brand-detect-preview');
      const logo = document.getElementById('brand-detect-logo');
      const nameEl = document.getElementById('brand-detect-name');
      const catEl = document.getElementById('exp-category');
      const recEl = document.getElementById('exp-recurring');
      const valLabel = document.getElementById('exp-value-label');

      if (brand) {
        preview.classList.remove('hidden');
        logo.style.backgroundColor = brand.bg;
        logo.innerHTML = brand.svg;
        nameEl.textContent = `${brand.name} reconhecido!`;
        catEl.value = brand.cat;
        if (brand.cat === 'Assinaturas') {
          recEl.checked = true;
          valLabel.textContent = `Valor da mensalidade (R$)`;
        } else {
          valLabel.textContent = `Valor (R$)`;
        }
      } else {
        preview.classList.add('hidden');
        valLabel.textContent = `Valor (R$)`;
      }
    }

    function openExpenseModal(ev = null) {
      document.getElementById('exp-name').value = '';
      document.getElementById('exp-value').value = '';
      document.getElementById('exp-month').value = String(new Date().getMonth());
      document.getElementById('exp-recurring').checked = false;
      document.getElementById('brand-detect-preview').classList.add('hidden');
      openAnimatedModal('expense-modal', ev);
    }

    function closeExpenseModal() {
      closeAnimatedModal('expense-modal');
    }

      function handleAddExpense(e) {
      e.preventDefault();
      const name = document.getElementById('exp-name').value.trim().slice(0, 60);
      const value = parseFloat(document.getElementById('exp-value').value);
      const month = Number(document.getElementById('exp-month').value);
      const category = document.getElementById('exp-category').value;
      const recurring = document.getElementById('exp-recurring').checked;

      if (!name || isNaN(value) || value <= 0) {
        showToast('Informe um nome e um valor válido.', null, 'warning');
        return;
      }
      if (value > 1000000) {
        showToast('O valor máximo permitido por lançamento é R$ 1.000.000,00.', null, 'warning');
        return;
      }

      const brand = detectBrandFromText(name);
      financeData.transactions.unshift({
        id: 'tx_' + Date.now(),
        name,
        value: Math.round(value * 100) / 100,
        month,
        category,
        recurring,
        dateStr: new Date().toLocaleDateString('pt-BR'),
        brandKey: brand ? brand.key : null
      });
      saveFinanceData();
      closeExpenseModal();
      renderFinanceUI();
      showToast(`Gasto "${name}" registrado!`, null, 'success');
    }

    function removeExpense(id) {
      financeData.transactions = financeData.transactions.filter(t => t.id !== id);
      saveFinanceData();
      renderFinanceUI();
      showToast('Transação removida.', null, 'info');
    }

    function openCardModal(ev = null) {
      if (financeData.card) {
        document.getElementById('card-holder').value = financeData.card.holder || '';
        document.getElementById('card-brand').value = financeData.card.brand || 'VISA';
        document.getElementById('card-limit').value = financeData.card.limit || '';
      } else {
        document.getElementById('card-holder').value = '';
        document.getElementById('card-limit').value = '';
      }
      openAnimatedModal('card-modal', ev);
    }

    function closeCardModal() {
      closeAnimatedModal('card-modal');
    }

     function handleSaveCard(e) {
      e.preventDefault();
      const holder = document.getElementById('card-holder').value.trim().toUpperCase().slice(0, 40);
      const brand = document.getElementById('card-brand').value;
      const limit = parseFloat(document.getElementById('card-limit').value);

      if (!holder) {
        showToast('Informe o nome ou apelido do cartão.', null, 'warning');
        return;
      }
      if (isNaN(limit) || limit <= 0 || limit > 1000000) {
        showToast('O limite mensal deve estar entre R$ 1,00 e R$ 1.000.000,00.', null, 'warning');
        return;
      }

      financeData.card = { holder, brand, limit: Math.round(limit * 100) / 100 };
      financeData.monthlyBudget = financeData.card.limit;
      saveFinanceData();
      closeCardModal();
      renderFinanceUI();
      showToast('Cartão salvo com segurança (sem dados sensíveis)!', null, 'success');
    }

    function removeSavedCard() {
      financeData.card = null;
      saveFinanceData();
      renderFinanceUI();
      showToast('Cartão removido.', null, 'info');
    }

    function formatBRL(v) {
      return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    function renderFinanceUI() {
      const totalValEl = document.getElementById('fin-total-value');
      if (!totalValEl) return;

      const filterPeriod = document.getElementById('fin-period-filter')?.value || 'all';
      const search = (document.getElementById('tx-search')?.value || '').toLowerCase().trim();
      const currentMonth = new Date().getMonth();

      const periodTxs = financeData.transactions.filter(t => filterPeriod === 'all' || t.month === currentMonth);
      const totalSpent = periodTxs.reduce((acc, t) => acc + t.value, 0);
      const budget = financeData.card?.limit || financeData.monthlyBudget || 2000;
      const budgetPct = Math.round((totalSpent / budget) * 100);

      totalValEl.textContent = formatBRL(totalSpent);
      document.getElementById('fin-pct-badge').textContent = `${budgetPct}% do limite (${formatBRL(budget)})`;

      // Gráfico de barras mensal (Jan–Dez)
      const monthTotals = new Array(12).fill(0);
      financeData.transactions.forEach(t => {
        if (t.month >= 0 && t.month < 12) monthTotals[t.month] += t.value;
      });
      const maxM = Math.max(100, ...monthTotals);
      const barChart = document.getElementById('fin-bar-chart');
      barChart.innerHTML = monthTotals.map((val, i) => {
        const hPct = val > 0 ? Math.max(12, Math.round((val / maxM) * 100)) : 8;
        const isCurrent = i === currentMonth;
        return `
          <div class="flex-1 flex flex-col items-center justify-end h-full group relative" title="${formatBRL(val)}">
            <div class="bar-col w-full max-w-[26px] rounded-t-lg ${isCurrent ? 'bg-white' : 'bg-white/40'}" style="height: ${hPct}%; opacity: ${val > 0 ? 1 : 0.45};"></div>
          </div>
        `;
      }).join('');

      // Meus cartões (Opcional)
      const cardSlot = document.getElementById('fin-card-visual-slot');
      const countBadge = document.getElementById('fin-cards-count');
      const remBtn = document.getElementById('fin-remove-card-btn');
      if (financeData.card) {
        countBadge.textContent = '1';
        remBtn.classList.remove('hidden');
        cardSlot.innerHTML = `
          <div class="relative mx-auto max-w-[330px] pt-2">
            <div class="card-stack-back-1 absolute inset-x-4 top-0 bottom-4 rounded-2xl"></div>
            <div class="card-stack-back-2 absolute inset-x-2 top-1.5 bottom-2 rounded-2xl"></div>
            <div class="relative rounded-2xl p-5 bg-white text-zinc-900 shadow-2xl border border-zinc-100">
              <div class="flex items-center justify-between mb-6">
                <div class="flex items-center gap-2.5">
                  <div class="w-9 h-7 rounded-md bg-gradient-to-br from-zinc-300 via-zinc-200 to-zinc-400 border border-zinc-300/80 shadow-inner"></div>
                  <svg class="w-5 h-5 text-zinc-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M8.5 16.5a5 5 0 0 1 0-9"/>
                    <path d="M12 18.5a8 8 0 0 1 0-13"/>
                    <path d="M15.5 20.5a11 11 0 0 1 0-17"/>
                  </svg>
                </div>
                <span class="font-black italic tracking-tight text-lg text-zinc-900">${escapeHtml(financeData.card.brand)}</span>
              </div>
              <p class="font-mono text-xs sm:text-sm font-semibold tracking-wider text-zinc-700 mb-5">CARTÃO VIRTUAL • PROTEGIDO</p>
              <div class="flex items-end justify-between text-[11px]">
                <div>
                  <span class="text-zinc-400 font-semibold block text-[9px] tracking-wider uppercase">Titular</span>
                  <span class="font-bold text-zinc-900 tracking-wide">${escapeHtml(financeData.card.holder)}</span>
                </div>
                <div class="text-right">
                <span class="text-zinc-400 font-semibold block text-[9px] tracking-wider uppercase">Limite mensal</span>
                <span class="font-mono font-bold text-zinc-900">${formatBRL(financeData.card.limit)}</span>
               </div>
              </div>
            </div>
          </div>
        `;
      } else {
        countBadge.textContent = '0';
        remBtn.classList.add('hidden');
        cardSlot.innerHTML = `
          <div class="rounded-2xl border-2 border-dashed border-white/35 p-6 text-center space-y-2">
            <p class="text-sm font-semibold">Nenhum cartão cadastrado</p>
            <p class="text-xs text-white/80">Você pode controlar todos os seus gastos mesmo sem cadastrar um cartão.</p>
          </div>
        `;
      }

      // Lista de transações recentes
      const txListEl = document.getElementById('fin-tx-list');
      const filteredTxs = periodTxs.filter(t => !search || t.name.toLowerCase().includes(search) || t.category.toLowerCase().includes(search));

      if (!filteredTxs.length) {
        txListEl.innerHTML = `<div class="p-6 text-center text-xs border border-dashed rounded-2xl" style="border-color: var(--border-color); color: var(--text-secondary);">Nenhum gasto registrado. Clique em <strong>"+ Registrar gasto"</strong> para adicionar compras ou assinaturas como Netflix e Spotify.</div>`;
      } else {
        txListEl.innerHTML = filteredTxs.map(t => {
          const brand = t.brandKey ? KNOWN_BRANDS.find(b => b.key === t.brandKey) : null;
          const catMeta = CATEGORY_META[t.category] || CATEGORY_META.Outros;
          const avatarHtml = brand
            ? `<div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-sm border border-black/10" style="background-color:${brand.bg};">${brand.svg}</div>`
            : `<div class="w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 ${catMeta.color}">${catMeta.icon}</div>`;

          return `
            <div class="flex items-center justify-between gap-3 p-3 rounded-2xl border hover:border-orange-400 transition" style="background-color: var(--bg-input); color: var(--text-primary); border-color: var(--border-color);">
              <div class="flex items-center gap-3 min-w-0">
                ${avatarHtml}
                <div class="min-w-0">
                  <p class="text-xs font-bold truncate" style="color: var(--text-primary);">${escapeHtml(t.name)} ${t.recurring ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-600 text-[9px] font-bold">MENSAL</span>' : ''}</p>
                  <p class="text-[11px]" style="color: var(--text-secondary);">${escapeHtml(t.category)} • ${escapeHtml(t.dateStr)}</p>
                </div>
              </div>
              <div class="flex items-center gap-3 shrink-0">
                <span class="text-xs font-extrabold" style="color: var(--text-primary);">${formatBRL(t.value)}</span>
                <button type="button" onclick="removeExpense('${t.id}')" title="Remover gasto" class="hover:text-red-500 text-xs font-bold px-1.5" style="color: var(--text-secondary);">✕</button>
              </div>
            </div>
          `;
        }).join('');
      }

      // Cards de Categorias com percentual real
      const catCardsEl = document.getElementById('fin-category-cards');
      const catSums = {};
      periodTxs.forEach(t => {
        catSums[t.category] = (catSums[t.category] || 0) + t.value;
      });
      const displayCats = ['Mercado', 'Restaurantes', 'Roupas', 'Assinaturas', 'Transporte', 'Esporte'];
      catCardsEl.innerHTML = displayCats.map(cat => {
        const val = catSums[cat] || 0;
        const pct = totalSpent > 0 ? Math.round((val / totalSpent) * 100) : 0;
        const meta = CATEGORY_META[cat] || CATEGORY_META.Outros;
        return `
          <div class="rounded-3xl p-4 border shadow-sm flex flex-col justify-between gap-2" style="background-color: var(--bg-card); color: var(--text-primary); border-color: var(--border-color);">
            <div class="flex items-center justify-between">
              <div class="w-9 h-9 rounded-2xl flex items-center justify-center text-base ${meta.color}">${meta.icon}</div>
              <span class="text-[11px] font-bold px-2 py-0.5 rounded-full" style="background-color: var(--bg-input); color: var(--text-secondary);">${pct}%</span>
            </div>
            <div>
              <p class="text-xs font-semibold" style="color: var(--text-secondary);">${cat}</p>
              <p class="text-sm font-extrabold mt-0.5" style="color: var(--text-primary);">${formatBRL(val)}</p>
            </div>
          </div>
        `;
      }).join('');
    }

    // =========================================================================
    // 17. INICIALIZAÇÃO GLOBAL
    // =========================================================================
        window.addEventListener('DOMContentLoaded', async () => {
      migrateLocalStorageV3ToV4();
      applyPrefsToDOM();
      initGlobalTooltips();
      initScrollRevealAndParallax();
      setupStaticPwaAssets();

      const params = new URLSearchParams(window.location.search);
      const oauthStatus = params.get('oauth');
      const authError = params.get('auth_error');
      if (oauthStatus || authError) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      const serverUser = await hydrateAuthenticatedServerSession();
      if (serverUser || getCurrentUser()) {
        enterApp();
        if (oauthStatus === 'google_ok') {
          showToast(`Bem-vindo(a), ${serverUser?.name || 'Usuário'}!`, null, 'success');
        }
      } else {
        goToLanding();
        if (authError) {
          showToast('Não foi possível concluir o login com o Google. Tente novamente.', null, 'error');
        }
      }
    });

        // =====================================================================
    // TIMER DE FOCO INTEGRADO À TAREFA (POMODORO NEXUS)
    // =====================================================================
    let focusState = {
      routineId: null,
      minutes: 25,
      secondsLeft: 25 * 60,
      intervalId: null,
      running: false
    };

       function openFocusTimer(routineId, ev = null) {
      const user = getCurrentUser();
      if (!user) return;
      const item = user.routines.find(r => r.id === routineId);
      if (!item) return;

      stopFocusInterval();
      focusState.routineId = routineId;
      focusState.minutes = 25;
      focusState.secondsLeft = 25 * 60;
      focusState.running = false;

      const titleEl = document.getElementById('focus-modal-title');
      const statusEl = document.getElementById('focus-timer-status');
      const toggleBtn = document.getElementById('focus-toggle-btn');

      if (titleEl) titleEl.textContent = `${item.time} • ${item.title}`;
      if (statusEl) statusEl.textContent = 'Pronto para iniciar';
      if (toggleBtn) toggleBtn.textContent = '▶ Iniciar Foco';

      updateFocusPresetStyles(25);
      updateFocusDisplay();
      openAnimatedModal('focus-timer-modal', ev);
    }

    function closeFocusTimerModal() {
      stopFocusInterval();
      focusState.running = false;
      closeAnimatedModal('focus-timer-modal');
    }

    function stopFocusInterval() {
      if (focusState.intervalId) {
        clearInterval(focusState.intervalId);
        focusState.intervalId = null;
      }
    }

    function updateFocusPresetStyles(mins) {
      [25, 5, 15].forEach(m => {
        const btn = document.getElementById(`focus-preset-${m}`);
        if (!btn) return;
        btn.className = m === mins
          ? 'py-2 rounded-lg bg-[#10B981] text-[#0F1115] text-xs font-bold transition'
          : 'py-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] text-xs font-semibold transition';
      });
    }

    function setFocusPreset(mins) {
      stopFocusInterval();
      focusState.running = false;
      focusState.minutes = mins;
      focusState.secondsLeft = mins * 60;
      updateFocusPresetStyles(mins);
      updateFocusDisplay();
      const statusEl = document.getElementById('focus-timer-status');
      const toggleBtn = document.getElementById('focus-toggle-btn');
      if (statusEl) statusEl.textContent = mins === 25 ? 'Sessão de foco pronta' : 'Pausa pronta';
      if (toggleBtn) toggleBtn.textContent = '▶ Iniciar';
    }

    function updateFocusDisplay() {
      const m = String(Math.floor(focusState.secondsLeft / 60)).padStart(2, '0');
      const s = String(focusState.secondsLeft % 60).padStart(2, '0');
      const disp = document.getElementById('focus-timer-display');
      if (disp) disp.textContent = `${m}:${s}`;
    }

    function toggleFocusTimer() {
      const toggleBtn = document.getElementById('focus-toggle-btn');
      const statusEl = document.getElementById('focus-timer-status');

      if (focusState.running) {
        stopFocusInterval();
        focusState.running = false;
        if (toggleBtn) toggleBtn.textContent = '▶ Continuar';
        if (statusEl) statusEl.textContent = 'Pausado';
        return;
      }

      focusState.running = true;
      if (toggleBtn) toggleBtn.textContent = '⏸ Pausar';
      if (statusEl) statusEl.textContent = focusState.minutes === 25 ? 'Em foco profundo...' : 'Descansando...';

      focusState.intervalId = setInterval(() => {
        if (focusState.secondsLeft > 0) {
          focusState.secondsLeft--;
          updateFocusDisplay();
        } else {
          stopFocusInterval();
          focusState.running = false;
          if (toggleBtn) toggleBtn.textContent = '▶ Iniciar';
                    if (statusEl) statusEl.textContent = 'Tempo concluído!';
          playFocusCompletionChime();
          showToast('Sessão de foco finalizada! Deseja marcar a tarefa como concluída?', () => completeFocusedRoutine(), 'success');
        }
      }, 1000);
    }

    function resetFocusTimer() {
      setFocusPreset(focusState.minutes);
    }

        function completeFocusedRoutine() {
      const user = getCurrentUser();
      if (!user || !focusState.routineId) return;
      const today = getLocalDateISO();
      if (!user.logs[today] || Array.isArray(user.logs[today])) user.logs[today] = {};
      user.logs[today][focusState.routineId] = true;
      saveCurrentUser(user);
      renderDailyChecklist();
      renderRoutineManager();
      refreshAnalyticsViews();
      closeFocusTimerModal();
      showToast('Atividade marcada como concluída hoje!', null, 'success');
    }

        // =====================================================================
    // REVISÃO RÁPIDA DE FIM DE DIA (CHECK-IN NOTURNO + MOVER PENDENTES)
    // =====================================================================
    let currentReviewEnergy = 'Médio';

    function openDailyReviewModal() {
      const user = getCurrentUser();
      if (!user) return;

      const now = new Date();
      const todayIdx = now.getDay();
      const todayISO = getLocalDateISO(now);
      const todayItems = (user.routines || []).filter(r => (r.daysOfWeek || []).includes(todayIdx));
      const doneCount = todayItems.filter(r => user.logs[todayISO] && user.logs[todayISO][r.id]).length;
      const pct = todayItems.length ? Math.round((doneCount / todayItems.length) * 100) : 100;

      const progLabel = document.getElementById('review-progress-label');
      if (progLabel) progLabel.textContent = `${doneCount}/${todayItems.length} (${pct}% concluído)`;

      const pendingItems = todayItems.filter(r => !(user.logs[todayISO] && user.logs[todayISO][r.id]));
      const listEl = document.getElementById('review-pending-list');
      if (listEl) {
        if (!pendingItems.length) {
          listEl.innerHTML = `<p class="text-xs text-[#34D399]">✓ Nenhuma tarefa pendente hoje. Excelente trabalho!</p>`;
        } else {
          listEl.innerHTML = `
            <p class="text-[11px] text-[#94A3B8]">Tarefas pendentes hoje:</p>
            ${pendingItems.map(item => `
              <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#14171D] border border-[#2A2F3A] text-xs">
                <span class="truncate text-[#F8FAFC]">${escapeHtml(item.time)} • ${escapeHtml(item.title)}</span>
                <button type="button" onclick="movePendingToTomorrow('${item.id}')" class="shrink-0 px-2.5 py-1 rounded-lg bg-[#10B981]/15 border border-[#10B981]/35 hover:bg-[#10B981]/25 text-[11px] font-semibold text-[#34D399]">
                  Mover p/ amanhã →
                </button>
              </div>
            `).join('')}
          `;
        }
      }

      const prevReview = user.dailyReviews?.[todayISO];
      selectReviewEnergy(prevReview?.energy || 'Médio');
      const prioInput = document.getElementById('review-tomorrow-priority');
      if (prioInput) prioInput.value = prevReview?.tomorrowPriority || '';

      document.getElementById('daily-review-modal')?.classList.remove('hidden');
    }

    function closeDailyReviewModal() {
      document.getElementById('daily-review-modal')?.classList.add('hidden');
    }

    function selectReviewEnergy(level) {
      currentReviewEnergy = level;
      document.querySelectorAll('.review-energy-btn').forEach(btn => {
        const active = btn.dataset.energy === level;
        btn.className = active
          ? 'review-energy-btn py-2.5 px-3 rounded-xl border border-[#10B981] bg-[#10B981]/15 text-xs font-bold text-[#34D399] transition'
          : 'review-energy-btn py-2.5 px-3 rounded-xl border border-[#2A2F3A] bg-[#1A1D24] text-xs font-semibold text-[#94A3B8] hover:border-[#10B981] transition';
      });
    }

    function saveDailyReview() {
      const user = getCurrentUser();
      if (!user) return;
      const todayISO = getLocalDateISO();
      const tomorrowPriority = (document.getElementById('review-tomorrow-priority')?.value || '').trim();

      if (!user.dailyReviews) user.dailyReviews = {};
      user.dailyReviews[todayISO] = {
        energy: currentReviewEnergy,
        tomorrowPriority,
        savedAt: new Date().toISOString()
      };

      // Se definiu prioridade nº 1 de amanhã, adiciona como hábito pontual para amanhã se desejar
      if (tomorrowPriority) {
        const tomorrowIdx = (new Date().getDay() + 1) % 7;
        const alreadyExists = user.routines.some(r => r.title.toLowerCase() === tomorrowPriority.toLowerCase());
        if (!alreadyExists) {
          user.routines.push({
            id: 'rot_' + Date.now(),
            title: `⭐ ${tomorrowPriority}`,
            time: '09:00',
            endTime: '',
            daysOfWeek: [tomorrowIdx]
          });
          user.routines.sort((a, b) => a.time.localeCompare(b.time));
        }
      }

      saveCurrentUser(user);
      renderRoutineManager();
      renderDailyChecklist();
      closeDailyReviewModal();
      showToast('Fechamento do dia salvo! Bom descanso.', null, 'success');
    }
    // =====================================================================
    // MENU AGRUPADO "MAIS OPÇÕES" E ATALHOS DE DIAS DA ROTINA
    // =====================================================================
    function toggleRoutineMoreMenu(e) {
      e?.stopPropagation();
      const menu = document.getElementById('routine-more-menu');
      const btn = document.getElementById('routine-more-btn');
      if (!menu) return;
      const willOpen = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !willOpen);
      if (btn) btn.setAttribute('aria-expanded', String(willOpen));
    }

    function closeRoutineMoreMenu() {
      const menu = document.getElementById('routine-more-menu');
      const btn = document.getElementById('routine-more-btn');
      if (menu) menu.classList.add('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    document.addEventListener('click', (e) => {
      const wrapper = document.getElementById('routine-more-wrapper');
      if (wrapper && !wrapper.contains(e.target)) {
        closeRoutineMoreMenu();
      }
    });

    function selectRoutinePresetDays(daysArray) {
      document.querySelectorAll('#new-routine-days input[type="checkbox"]').forEach(cb => {
        cb.checked = daysArray.includes(Number(cb.value));
      });
    }
    // =====================================================================
    // HISTÓRICO DE ATIVIDADES ADIADAS & REVISÕES NA ABA RELATÓRIOS
    // =====================================================================
    function movePendingToTomorrow(routineId) {
      const user = getCurrentUser();
      if (!user) return;
      const item = user.routines.find(r => r.id === routineId);
      if (!item) return;

      const todayISO = getLocalDateISO();
      const tomorrowDate = new Date();
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);
      const tomorrowIdx = tomorrowDate.getDay();
      const tomorrowISO = getLocalDateISO(tomorrowDate);

      if (!item.daysOfWeek.includes(tomorrowIdx)) {
        item.daysOfWeek.push(tomorrowIdx);
        item.daysOfWeek.sort((a, b) => a - b);
      }

      if (!Array.isArray(user.deferredLogs)) user.deferredLogs = [];
      user.deferredLogs.unshift({
        id: 'def_' + Date.now(),
        routineId: item.id,
        title: item.title,
        time: item.time,
        fromDate: todayISO,
        toDate: tomorrowISO,
        movedAt: new Date().toISOString()
      });

      saveCurrentUser(user);
      renderRoutineManager();
      renderDailyChecklist();
      openDailyReviewModal();
      if (typeof renderDeferredAndReviewsReport === 'function') renderDeferredAndReviewsReport();
      showToast(`"${item.title}" movido para amanhã e registrado nos Relatórios!`, null, 'success');
    }

    function renderDeferredAndReviewsReport() {
      const user = getCurrentUser();
      const deferredBox = document.getElementById('reports-deferred-list');
      const reviewsBox = document.getElementById('reports-reviews-list');
      const defBadge = document.getElementById('deferred-tasks-badge');
      const revBadge = document.getElementById('reviews-count-badge');
      if (!user || !deferredBox || !reviewsBox) return;

      const deferred = Array.isArray(user.deferredLogs) ? user.deferredLogs : [];
      if (defBadge) defBadge.textContent = String(deferred.length);

      if (!deferred.length) {
        deferredBox.innerHTML = `<p class="text-xs text-[#64748B] py-4 text-center">Nenhuma atividade adiada até agora. Quando você mover uma tarefa pendente na Revisão do Dia, ela aparecerá aqui.</p>`;
      } else {
        deferredBox.innerHTML = deferred.map(d => `
          <div class="p-3 rounded-xl bg-[#1A1D24] border border-[#2A2F3A] flex items-center justify-between gap-2 text-xs">
            <div class="min-w-0">
              <p class="font-semibold text-[#F8FAFC] truncate">${escapeHtml(d.time)} • ${escapeHtml(d.title)}</p>
              <p class="text-[11px] text-[#94A3B8] mt-0.5">De ${escapeHtml(d.fromDate)} → ${escapeHtml(d.toDate)}</p>
            </div>
            <span class="shrink-0 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[10px] font-semibold text-amber-300">Adiada</span>
          </div>
        `).join('');
      }

      const reviewsObj = user.dailyReviews || {};
      const reviewDates = Object.keys(reviewsObj).sort((a, b) => b.localeCompare(a));
      if (revBadge) revBadge.textContent = String(reviewDates.length);

      if (!reviewDates.length) {
        reviewsBox.innerHTML = `<p class="text-xs text-[#64748B] py-4 text-center">Nenhum fechamento noturno salvo ainda. Use o botão "Revisão do Dia" na Agenda de Rotina.</p>`;
      } else {
        reviewsBox.innerHTML = reviewDates.map(dateKey => {
          const rev = reviewsObj[dateKey];
          const energyColor = rev.energy === 'Alto'
            ? 'text-[#34D399] bg-[#10B981]/15 border-[#10B981]/30'
            : rev.energy === 'Baixo'
              ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
              : 'text-sky-300 bg-sky-500/10 border-sky-500/30';
          return `
            <div class="p-3 rounded-xl bg-[#1A1D24] border border-[#2A2F3A] space-y-1.5 text-xs">
              <div class="flex items-center justify-between gap-2">
                <span class="font-mono font-bold text-[#F8FAFC]">${escapeHtml(dateKey)}</span>
                <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${energyColor}">Energia: ${escapeHtml(rev.energy || 'Médio')}</span>
              </div>
              ${rev.tomorrowPriority ? `<p class="text-[11px] text-[#94A3B8]">⭐ Prioridade definida: <span class="text-[#F8FAFC] font-medium">${escapeHtml(rev.tomorrowPriority)}</span></p>` : '<p class="text-[11px] text-[#64748B]">Sem prioridade extra registrada</p>'}
            </div>
          `;
        }).join('');
      }
    }
      function toggleInboxDrawer(forceOpen = null, focusInput = false) {
  const body = document.getElementById('inbox-drawer-body');
  const chev = document.getElementById('inbox-drawer-chevron');
  if (!body) return;

  const isCurrentlyOpen = !body.classList.contains('hidden');
  const willOpen = forceOpen !== null ? forceOpen : !isCurrentlyOpen;

  body.classList.toggle('hidden', !willOpen);
  body.classList.toggle('is-open', willOpen);
  if (chev) chev.style.transform = willOpen ? 'rotate(180deg)' : 'rotate(0deg)';

  if (willOpen && focusInput) {
    setTimeout(() => document.getElementById('inbox-task-input')?.focus(), 80);
  }
}

function toggleHabitFormDrawer(forceOpen = null, focusInput = false) {
  const body = document.getElementById('habit-form-drawer-body');
  const chev = document.getElementById('habit-form-chevron');
  if (!body) return;

  const isCurrentlyOpen = !body.classList.contains('hidden');
  const willOpen = forceOpen !== null ? forceOpen : !isCurrentlyOpen;

  body.classList.toggle('hidden', !willOpen);
  body.classList.toggle('is-open', willOpen);
  if (chev) chev.style.transform = willOpen ? 'rotate(180deg)' : 'rotate(0deg)';

  if (willOpen && focusInput) {
    setTimeout(() => document.getElementById('routine-title-input')?.focus(), 80);
  }
}

    function addInboxTask(e) {
  e.preventDefault();
  const user = getCurrentUser();
  if (!user) return;

  const input = document.getElementById('inbox-task-input');
  const prioritySelect = document.getElementById('inbox-task-priority');
  const title = (input?.value || '').trim().slice(0, 120);
  const priority = prioritySelect?.value || 'Média';

  if (!title) return;

  if (!Array.isArray(user.inboxTasks)) user.inboxTasks = [];
  user.inboxTasks.unshift({
    id: 'inb_' + Date.now(),
    title,
    priority,
    done: false,
    createdAt: new Date().toISOString()
  });

  saveCurrentUser(user);
  input.value = '';
  if (prioritySelect) prioritySelect.value = 'Média';
  renderInboxTasks();
  showToast('Tarefa adicionada à Caixa de Entrada!', null, 'success');
}

function toggleInboxTask(id) {
  const user = getCurrentUser();
  if (!user || !Array.isArray(user.inboxTasks)) return;
  const task = user.inboxTasks.find(t => t.id === id);
  if (!task) return;

  task.done = !task.done;
  task.completedAt = task.done ? new Date().toISOString() : null;
  saveCurrentUser(user);
  renderInboxTasks();
  if (task.done) {
    showToast(`"${task.title}" concluída!`, null, 'success');
  }
}

function removeInboxTask(id) {
  const user = getCurrentUser();
  if (!user || !Array.isArray(user.inboxTasks)) return;
  user.inboxTasks = user.inboxTasks.filter(t => t.id !== id);
  saveCurrentUser(user);
  renderInboxTasks();
  showToast('Tarefa removida da Caixa de Entrada.', null, 'info');
}

function promoteInboxToRoutine(id) {
  const user = getCurrentUser();
  if (!user || !Array.isArray(user.inboxTasks)) return;

  const task = user.inboxTasks.find(t => String(t.id) === String(id));
  if (!task) return;

  // Abre a gaveta "Criar novo hábito" e foca no título
  if (typeof toggleHabitFormDrawer === 'function') {
    toggleHabitFormDrawer(true, true);
  } else {
    const body = document.getElementById('habit-form-drawer-body');
    if (body) body.classList.remove('hidden');
  }

  // Preenche o nome e a prioridade da tarefa no formulário
  const titleInput = document.getElementById('routine-title-input');
  const prioritySelect = document.getElementById('routine-priority-input');

  if (titleInput) {
    titleInput.value = task.title;
    titleInput.focus();
  }
  if (prioritySelect && task.priority) {
    prioritySelect.value = task.priority;
  }

  // Remove da Caixa de Entrada e atualiza a tela
  user.inboxTasks = user.inboxTasks.filter(t => String(t.id) !== String(id));
  saveCurrentUser(user);
  renderInboxTasks();

  // Rola suavemente até o formulário aberto
  document.getElementById('habit-form-drawer-body')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  showToast('Título enviado para o formulário de hábito. Defina o horário e salve!', null, 'info');
}

function renderInboxTasks() {
  const user = getCurrentUser();
  const box = document.getElementById('inbox-tasks-list');
  const summaryEl = document.getElementById('inbox-summary-text');
  if (!user || !box) return;

  if (!Array.isArray(user.inboxTasks)) user.inboxTasks = [];
  const todayISO = getLocalDateISO(new Date());

  const isTaskOverdue = (t) => {
    if (t.done || !t.createdAt) return false;
    const createdISO = getLocalDateISO(new Date(t.createdAt));
    return createdISO < todayISO;
  };

  const pendingTasks = user.inboxTasks.filter(t => !t.done);
  const overdueCount = pendingTasks.filter(isTaskOverdue).length;

  if (summaryEl) {
    const pendingLabel = `${pendingTasks.length} ${pendingTasks.length === 1 ? 'tarefa pendente' : 'tarefas pendentes'}`;
    if (overdueCount > 0) {
      summaryEl.innerHTML = `${pendingLabel} <span class="text-[#64748B] mx-1">·</span> <span class="text-amber-400/90 font-medium">${overdueCount} ${overdueCount === 1 ? 'atrasada' : 'atrasadas'}</span>`;
    } else {
      summaryEl.textContent = pendingLabel;
    }
  }

  if (!user.inboxTasks.length) {
    box.innerHTML = `<p class="text-xs text-[#64748B] py-2 text-center">Nenhuma tarefa avulsa pendente. Use o campo acima para descarregar ideias rápidas.</p>`;
    if (typeof renderRoutineOverviewBar === 'function') renderRoutineOverviewBar();
    return;
  }

  // Ordena: pendentes primeiro, depois por prioridade (Alta -> Média -> Baixa)
  const priorityRank = { Alta: 1, Média: 2, Baixa: 3 };
  const sorted = [...user.inboxTasks].sort((a, b) => {
    if (Number(a.done) !== Number(b.done)) return Number(a.done) - Number(b.done);
    return (priorityRank[a.priority] || 2) - (priorityRank[b.priority] || 2);
  });

  const getPriorityBadge = (priority) => {
    const p = priority || 'Média';
    if (p === 'Alta') {
      return `<span class="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-[10px] font-bold text-rose-300 shrink-0">Alta</span>`;
    }
    if (p === 'Baixa') {
      return `<span class="px-2 py-0.5 rounded-md bg-slate-500/15 border border-slate-500/30 text-[10px] font-semibold text-slate-300 shrink-0">Baixa</span>`;
    }
    return `<span class="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-300 shrink-0">Média</span>`;
  };

  box.innerHTML = sorted.map(t => {
    const overdue = isTaskOverdue(t);
    return `
      <div class="flex items-center justify-between gap-2 p-2.5 px-3 rounded-xl border transition ${t.done ? 'border-[#2A2F3A]/50 bg-[#0F1115]/40 opacity-60' : 'border-[#2A2F3A] bg-[#1A1D24]'}">
        <button type="button" onclick="toggleInboxTask('${t.id}')" class="flex items-center gap-2.5 min-w-0 flex-1 text-left">
          <span class="w-4 h-4 rounded-md border flex items-center justify-center text-[10px] font-bold shrink-0 ${t.done ? 'bg-[#10B981] border-[#10B981] text-[#0F1115]' : 'border-[#64748B] text-transparent'}">✓</span>
          ${getPriorityBadge(t.priority)}
          <span class="text-xs truncate ${t.done ? 'line-through text-[#64748B]' : 'text-[#F8FAFC] font-medium'}">${escapeHtml(t.title)}</span>
          ${overdue ? `<span class="px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/25 text-[10px] font-medium text-amber-300/90 shrink-0">Atrasada</span>` : ''}
        </button>
        <div class="flex items-center gap-1.5 shrink-0">
          ${!t.done ? `<button type="button" onclick="promoteInboxToRoutine('${t.id}')" title="Agendar horário para esta tarefa" class="px-2 py-1 rounded-lg border border-[#2A2F3A] hover:border-[#10B981] text-[10px] font-semibold text-[#34D399]">Agendar</button>` : ''}
          <button type="button" onclick="removeInboxTask('${t.id}')" aria-label="Remover tarefa" class="px-1.5 py-1 rounded-lg text-xs text-[#64748B] hover:text-red-400 font-bold">✕</button>
        </div>
      </div>
    `;
  }).join('');

  // Atualiza automaticamente o contador "Tarefas pendentes" na Visão Geral do Dia
  if (typeof renderRoutineOverviewBar === 'function') {
    renderRoutineOverviewBar();
  }
}

        // =====================================================================
    // MICRO-INTERAÇÕES: FECHAR MODAIS NO BACKDROP + ACORDE SUAVE WEB AUDIO
    // =====================================================================
    document.addEventListener('click', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('ux-modal-backdrop')) {
        const id = e.target.id;
        if (id === 'settings-modal') closeSettings();
        else if (id === 'project-modal') closeProjectModal();
        else if (id === 'personal-modal') closePersonalModal();
        else if (id === 'diet-modal') closeDietModal();
        else if (id === 'tutorial-modal') closeTutorial();
        else if (id === 'visual-routine-modal') closeVisualRoutineModal();
        else if (id === 'pdf-consent-modal') closePdfShareConsentModal();
        else if (id === 'feedback-status-modal') closeFeedbackStatusModal();
        else if (id === 'backup-confirm-modal') closeBackupConfirmModal();
        else if (id === 'delete-account-modal') closeDeleteAccountModal();
        else if (id === 'shortcuts-modal') closeShortcutsModal();
        else if (id === 'nexus-history-modal') closeNexusHistoryModal();
        else if (id === 'doc-viewer-modal') closeDocViewerModal();
        else if (id === 'expense-modal') closeExpenseModal();
        else if (id === 'card-modal') closeCardModal();
        else if (id === 'edit-routine-modal') closeEditRoutineModal();
        else if (id === 'focus-timer-modal') closeFocusTimerModal();
        else if (id === 'daily-review-modal') closeDailyReviewModal();
        else if (id === 'command-palette-modal') closeCommandPalette();
        else if (id === 'privacy-policy-modal') closePrivacyPolicyModal();
        else closeAnimatedModal(id);
      }
    });

    function playFocusCompletionChime() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const notes = [523.25, 659.25, 783.99]; // Acorde suave C5 - E5 - G5
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const start = ctx.currentTime + idx * 0.14;
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.08, start + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.7);
        });
      } catch (_) {}
    }

        // =====================================================================
    // PALETA DE COMANDOS (CTRL + K) & ATALHOS GLOBAIS DE TECLADO
    // =====================================================================
    let cmdPaletteItems = [];
    let cmdPaletteSelectedIndex = 0;

    function openCommandPalette(ev = null) {
      const appVisible = !document.getElementById('app-screen')?.classList.contains('hidden');
      if (!appVisible) return;

      const input = document.getElementById('cmd-palette-input');
      if (input) input.value = '';
      cmdPaletteSelectedIndex = 0;
      renderCommandPaletteList('');
      openAnimatedModal('command-palette-modal', ev);
      setTimeout(() => input?.focus(), 40);
    }

    function closeCommandPalette() {
      closeAnimatedModal('command-palette-modal');
    }

    function getAvailableCommands() {
      const user = getCurrentUser();
      const baseCommands = [
        { id: 'nav-chat', group: 'Navegação', icon: '💬', label: 'Ir para Chat com Agente Gemini', shortcut: '1', action: () => switchMainView('chat') },
        { id: 'nav-projetos', group: 'Navegação', icon: '📁', label: 'Ir para Projetos', shortcut: '2', action: () => switchMainView('projetos') },
        { id: 'nav-rotina', group: 'Navegação', icon: '📅', label: 'Ir para Agenda de Rotina', shortcut: '3', action: () => switchMainView('rotina') },
        { id: 'nav-faturas', group: 'Navegação', icon: '💳', label: 'Ir para Faturas do Cartão', shortcut: '4', action: () => switchMainView('faturas') },
        { id: 'nav-painel', group: 'Navegação', icon: '📊', label: 'Ir para Painel de Produtividade', shortcut: '5', action: () => switchMainView('painel') },
        { id: 'nav-relatorios', group: 'Navegação', icon: '📈', label: 'Ir para Relatórios & Histórico', shortcut: '6', action: () => switchMainView('relatorios') },
        { id: 'act-new-habit', group: 'Ações Rápidas', icon: '➕', label: 'Criar novo hábito na Agenda', shortcut: 'N', action: () => { switchMainView('rotina'); if (typeof toggleHabitFormDrawer === 'function') toggleHabitFormDrawer(true, true); else document.getElementById('routine-title-input')?.focus(); } },
        { id: 'act-inbox', group: 'Ações Rápidas', icon: '📥', label: 'Anotar ideia rápida na Caixa de Entrada', shortcut: 'I', action: () => { switchMainView('rotina'); if (typeof toggleInboxDrawer === 'function') toggleInboxDrawer(true, true); else document.getElementById('inbox-task-input')?.focus(); } },
        { id: 'act-review', group: 'Ações Rápidas', icon: '🌙', label: 'Abrir Revisão de Fim de Dia', shortcut: 'R', action: () => openDailyReviewModal() },
        { id: 'act-visual', group: 'Acessibilidade & Foco', icon: '🧩', label: 'Abrir Rotina Visual Passo a Passo (TEA/TDAH)', shortcut: '', action: () => toggleVisualRoutineModal() },
        { id: 'act-hardday', group: 'Acessibilidade & Foco', icon: '🛡️', label: isHardDayModeActive ? 'Desativar Modo Dia Difícil' : 'Ativar Modo Dia Difícil (2 prioridades)', shortcut: '', action: () => toggleHardDayMode() },
        { id: 'act-settings', group: 'Sistema', icon: '⚙️', label: 'Abrir Configurações & LGPD', shortcut: '', action: () => openSettings('conta') },
        { id: 'act-shortcuts', group: 'Sistema', icon: '⌨️', label: 'Ver todos os Atalhos de Teclado', shortcut: 'Ctrl+/', action: () => openShortcutsModal() }
      ];

      // Adiciona dinamicamente cada hábito do usuário para iniciar Modo Foco com 1 Enter
      if (user && Array.isArray(user.routines)) {
        user.routines.forEach(r => {
          baseCommands.push({
            id: `focus-${r.id}`,
            group: 'Iniciar Modo Foco (Pomodoro)',
            icon: '▶',
            label: `Focar em: ${r.title} (${r.time})`,
            shortcut: 'Foco',
            action: () => openFocusTimer(r.id)
          });
        });
      }

      return baseCommands;
    }

    function renderCommandPaletteList(query = '') {
      const box = document.getElementById('cmd-palette-results');
      if (!box) return;

      const q = normalizeText(query.trim());
      const all = getAvailableCommands();
      cmdPaletteItems = q
        ? all.filter(c => normalizeText(c.label).includes(q) || normalizeText(c.group).includes(q))
        : all;

      if (cmdPaletteSelectedIndex >= cmdPaletteItems.length) {
        cmdPaletteSelectedIndex = 0;
      }

      if (!cmdPaletteItems.length) {
        box.innerHTML = `<div class="p-6 text-center text-xs text-[#64748B]">Nenhum comando encontrado para "<strong class="text-[#94A3B8]">${escapeHtml(query)}</strong>".</div>`;
        return;
      }

      let lastGroup = '';
      box.innerHTML = cmdPaletteItems.map((item, idx) => {
        const isSelected = idx === cmdPaletteSelectedIndex;
        const groupHeader = item.group !== lastGroup
          ? `<div class="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">${escapeHtml(item.group)}</div>`
          : '';
        lastGroup = item.group;

        return `
          ${groupHeader}
          <button type="button" data-cmd-idx="${idx}" onmouseenter="cmdPaletteSelectedIndex=${idx}; highlightSelectedCommand()" onclick="executeCommandPaletteItem(${idx})" class="cmd-palette-row w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left text-xs transition ${isSelected ? 'bg-[#10B981]/15 border border-[#10B981]/40 text-[#F8FAFC]' : 'border border-transparent text-[#94A3B8] hover:bg-[#1A1D24]'}">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-5 text-center shrink-0 ${item.id.startsWith('focus-') ? 'text-[#34D399] font-bold' : ''}">${item.icon}</span>
              <span class="font-medium truncate ${isSelected ? 'text-[#F8FAFC] font-semibold' : ''}">${escapeHtml(item.label)}</span>
            </div>
            ${item.shortcut ? `<kbd class="px-2 py-0.5 rounded bg-[#0F1115] border border-[#2A2F3A] text-[10px] font-mono text-[#34D399] shrink-0">${escapeHtml(item.shortcut)}</kbd>` : ''}
          </button>
        `;
      }).join('');
    }

    function highlightSelectedCommand() {
      document.querySelectorAll('.cmd-palette-row').forEach((row, idx) => {
        const isSelected = idx === cmdPaletteSelectedIndex;
        row.className = `cmd-palette-row w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left text-xs transition ${isSelected ? 'bg-[#10B981]/15 border border-[#10B981]/40 text-[#F8FAFC]' : 'border border-transparent text-[#94A3B8] hover:bg-[#1A1D24]'}`;
        if (isSelected) row.scrollIntoView({ block: 'nearest' });
      });
    }

    function handleCommandPaletteKeydown(e) {
      if (!cmdPaletteItems.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        cmdPaletteSelectedIndex = (cmdPaletteSelectedIndex + 1) % cmdPaletteItems.length;
        highlightSelectedCommand();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        cmdPaletteSelectedIndex = (cmdPaletteSelectedIndex - 1 + cmdPaletteItems.length) % cmdPaletteItems.length;
        highlightSelectedCommand();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        executeCommandPaletteItem(cmdPaletteSelectedIndex);
      }
    }

    function executeCommandPaletteItem(idx) {
      const item = cmdPaletteItems[idx];
      if (!item) return;
      closeCommandPalette();
      item.action();
    }

    // Listener global para Ctrl+K e atalhos rápidos de 1 tecla (fora de inputs)
    document.addEventListener('keydown', (e) => {
      const appVisible = !document.getElementById('app-screen')?.classList.contains('hidden');
      if (!appVisible) return;

      // Ctrl+K ou Cmd+K abre/fecha a Paleta de Comandos de qualquer lugar
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const modal = document.getElementById('command-palette-modal');
        if (modal && !modal.classList.contains('hidden')) closeCommandPalette();
        else openCommandPalette();
        return;
      }

      // Ignora atalhos de 1 tecla se estiver digitando em input/textarea/select ou com modal aberto
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable;
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey || getActiveOpenDialog()) return;

      const key = e.key.toLowerCase();
      if (key === '1') { e.preventDefault(); switchMainView('chat'); }
      else if (key === '2') { e.preventDefault(); switchMainView('projetos'); }
      else if (key === '3') { e.preventDefault(); switchMainView('rotina'); }
      else if (key === '4') { e.preventDefault(); switchMainView('faturas'); }
      else if (key === '5') { e.preventDefault(); switchMainView('painel'); }
      else if (key === '6') { e.preventDefault(); switchMainView('relatorios'); }
      else if (key === 'r') { e.preventDefault(); openDailyReviewModal(); }
      else if (key === 'n') {
        e.preventDefault();
        switchMainView('rotina');
        if (typeof toggleHabitFormDrawer === 'function') toggleHabitFormDrawer(true, true);
        else document.getElementById('routine-title-input')?.focus();
      }
    });
    // =====================================================================
    // ALTERNADOR HOJE | SEMANA (SEG–DOM) NA LINHA DO TEMPO
    // =====================================================================
    let routineTimelineMode = 'today';

    function setRoutineTimelineMode(mode) {
      routineTimelineMode = mode === 'week' ? 'week' : 'today';
      const btnToday = document.getElementById('timeline-mode-today');
      const btnWeek = document.getElementById('timeline-mode-week');
      const titleEl = document.getElementById('timeline-section-title');

      if (btnToday && btnWeek) {
        btnToday.className = routineTimelineMode === 'today'
          ? 'px-2.5 py-1 rounded-lg bg-[#10B981] text-[#0F1115] font-bold transition'
          : 'px-2.5 py-1 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] font-semibold transition';
        btnWeek.className = routineTimelineMode === 'week'
          ? 'px-2.5 py-1 rounded-lg bg-[#10B981] text-[#0F1115] font-bold transition'
          : 'px-2.5 py-1 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] font-semibold transition';
      }

      if (titleEl) {
        titleEl.textContent = routineTimelineMode === 'week'
          ? 'Visão Panorâmica da Semana'
          : 'Linha do Tempo de Hoje';
      }

      renderRoutineTimeline();
    }

    function renderRoutineTimeline() {
      const user = getCurrentUser();
      const box = document.getElementById('routine-timeline-container');
      const badge = document.getElementById('timeline-today-badge');
      if (!user || !box) return;

      const now = new Date();
      const todayIdx = now.getDay();
      const todayISO = getLocalDateISO(now);
      const nowMins = now.getHours() * 60 + now.getMinutes();

      // MODO 2: GRADE PANORÂMICA DE 7 COLUNAS (SEG A DOM)
      if (routineTimelineMode === 'week') {
        const weekOrder = [
          { idx: 1, label: 'Seg' },
          { idx: 2, label: 'Ter' },
          { idx: 3, label: 'Qua' },
          { idx: 4, label: 'Qui' },
          { idx: 5, label: 'Sex' },
          { idx: 6, label: 'Sáb' },
          { idx: 0, label: 'Dom' }
        ];

        const totalWeekly = weekOrder.reduce((acc, d) => {
          return acc + (user.routines || []).filter(r => (r.daysOfWeek || []).includes(d.idx)).length;
        }, 0);

        if (badge) {
          badge.textContent = `${totalWeekly} bloco${totalWeekly === 1 ? '' : 's'} na semana`;
        }

        box.innerHTML = `
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
            ${weekOrder.map(day => {
              const items = (user.routines || [])
                .filter(r => (r.daysOfWeek || []).includes(day.idx))
                .sort((a, b) => a.time.localeCompare(b.time));
              const isToday = day.idx === todayIdx;

              return `
                <div class="rounded-xl border p-2.5 flex flex-col gap-2 ${isToday ? 'border-[#10B981]/60 bg-[#10B981]/[0.06]' : 'border-[#2A2F3A] bg-[#1A1D24]/70'}">
                  <div class="flex items-center justify-between border-b border-[#2A2F3A] pb-1.5">
                    <span class="text-xs font-bold ${isToday ? 'text-[#34D399]' : 'text-[#F8FAFC]'}">${day.label}${isToday ? ' • Hoje' : ''}</span>
                    <span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#0F1115] text-[#94A3B8]">${items.length}</span>
                  </div>
                  <div class="space-y-1.5 min-h-[72px]">
                    ${items.length
                      ? items.map(it => `
                          <button type="button" onclick="openFocusTimer('${it.id}')" title="Iniciar foco em ${escapeHtml(it.title)}" class="w-full text-left p-2 rounded-lg bg-[#14171D] border border-[#2A2F3A] hover:border-[#10B981] transition space-y-0.5">
                            <span class="block text-[10px] font-mono font-bold text-[#34D399]">${escapeHtml(it.endTime ? `${it.time}–${it.endTime}` : it.time)}</span>
                            <span class="block text-[11px] font-medium text-[#F8FAFC] leading-snug line-clamp-2">${escapeHtml(it.title)}</span>
                          </button>
                        `).join('')
                      : `<p class="text-[11px] text-[#64748B] italic py-4 text-center">Livre</p>`
                    }
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
        return;
      }

      // MODO 1: LINHA DO TEMPO DE HOJE (COM ESPAÇOS LIVRES)
      if (badge) {
        badge.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} agora`;
      }

      const todayItems = (user.routines || [])
        .filter(r => (r.daysOfWeek || []).includes(todayIdx))
        .sort((a, b) => a.time.localeCompare(b.time));

      if (!todayItems.length) {
        box.innerHTML = `<p class="text-xs text-[#94A3B8] text-center py-4">Nenhuma atividade agendada para hoje (${WEEKDAY_SHORT[todayIdx]}). Seu dia está livre!</p>`;
        return;
      }

      const toMins = (t) => {
        const [h, m] = (t || '08:00').split(':').map(Number);
        return h * 60 + m;
      };

      const formatGap = (mins) => {
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        if (h > 0 && m > 0) return `${h}h ${m}min livre`;
        if (h > 0) return `${h}h livre${h > 1 ? 's' : ''}`;
        return `${m}min livres`;
      };

           let html = '<div class="space-y-0">';
      todayItems.forEach((item, idx) => {
        const startM = toMins(item.time);
        const endM = item.endTime ? toMins(item.endTime) : startM + 45;
        const done = !!(user.logs[todayISO] && user.logs[todayISO][item.id]);
        const isCurrent = nowMins >= startM && nowMins <= endM;
        const isLast = idx === todayItems.length - 1;

        let gapHtml = '';
        if (idx > 0) {
          const prev = todayItems[idx - 1];
          const prevEnd = prev.endTime ? toMins(prev.endTime) : toMins(prev.time) + 45;
          const gap = startM - prevEnd;
          if (gap >= 20) {
            gapHtml = `
              <div class="flex gap-4">
                <div class="w-14 shrink-0"></div>
                <div class="relative flex flex-col items-center">
                  <span class="w-px flex-1 bg-[#2A2F3A]"></span>
                </div>
                <div class="flex-1 pb-3">
                  <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-dashed border-[#2A2F3A] bg-[#0F1115]/60 text-[11px] text-[#64748B]">
                    ⏳ ${formatGap(gap)} (${prev.endTime || prev.time} → ${item.time})
                  </span>
                </div>
              </div>
            `;
          }
        }

        html += gapHtml + `
          <div class="flex gap-4">
            <!-- Horário à esquerda -->
            <div class="w-14 pt-1 text-right shrink-0">
              <span class="text-xs font-mono font-bold ${done || isCurrent ? 'text-[#34D399]' : 'text-[#94A3B8]'}">${escapeHtml(item.time)}</span>
            </div>

            <!-- Eixo vertical + marcador -->
            <div class="relative flex flex-col items-center">
              <span class="w-3 h-3 rounded-full mt-1.5 z-10 ${
                done
                  ? 'bg-[#10B981] ring-4 ring-[#10B981]/20'
                  : isCurrent
                    ? 'bg-[#34D399] animate-pulse ring-4 ring-[#10B981]/20'
                    : 'bg-[#14171D] border-2 border-[#64748B]'
              }"></span>
              ${!isLast ? `<span class="w-px flex-1 bg-[#2A2F3A] my-1"></span>` : ''}
            </div>

            <!-- Cartão da atividade -->
            <div class="flex-1 ${!isLast ? 'pb-5' : ''}">
              <div class="flex items-center justify-between gap-3 p-3.5 rounded-xl border transition ${isCurrent ? 'border-[#10B981] bg-[#10B981]/10' : 'border-[#2A2F3A] bg-[#1A1D24]'}">
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <p class="text-xs sm:text-sm font-bold text-[#F8FAFC] truncate">${escapeHtml(item.title)}</p>
                    ${isCurrent ? '<span class="px-2 py-0.5 rounded-full bg-[#10B981] text-[#0F1115] text-[10px] font-extrabold">AGORA</span>' : ''}
                  </div>
                  <p class="text-[11px] mt-1 font-medium ${done ? 'text-[#34D399]' : 'text-[#94A3B8]'}">
                    ${done ? '● Concluído' : '○ Pendente'}${item.endTime ? ` • Até ${escapeHtml(item.endTime)}` : ''}
                  </p>
                </div>
                <button type="button" onclick="openFocusTimer('${item.id}')" class="shrink-0 px-3 py-1.5 rounded-lg bg-[#14171D] border border-[#2A2F3A] hover:border-[#10B981] text-xs font-semibold text-[#34D399] transition">
                  ▶ Foco
                </button>
              </div>
            </div>
          </div>
        `;
      });
      html += '</div>';

      box.innerHTML = html;
    }
    // =====================================================================
    // SUBTAREFAS / MICRO-PASSOS DENTRO DE CADA HÁBITO
    // =====================================================================
    let expandedHabitSubtasks = {};

    function toggleHabitSubtasksPanel(routineId) {
      expandedHabitSubtasks[routineId] = !expandedHabitSubtasks[routineId];
      renderRoutineManager();
    }

    function addHabitSubtask(e, routineId) {
      e.preventDefault();
      const user = getCurrentUser();
      if (!user) return;
      const item = user.routines.find(r => r.id === routineId);
      if (!item) return;

      const input = document.getElementById(`subtask-input-${routineId}`);
      const text = (input?.value || '').trim();
      if (!text) return;

      if (!Array.isArray(item.subtasks)) item.subtasks = [];
      item.subtasks.push({
        id: 'sub_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        title: text.slice(0, 100),
        done: false
      });

      expandedHabitSubtasks[routineId] = true;
      saveCurrentUser(user);
      renderRoutineManager();
      renderDailyChecklist();
    }

    function toggleHabitSubtaskDone(routineId, subtaskId) {
      const user = getCurrentUser();
      if (!user) return;
      const item = user.routines.find(r => r.id === routineId);
      if (!item || !Array.isArray(item.subtasks)) return;

      const sub = item.subtasks.find(s => s.id === subtaskId);
      if (!sub) return;
      sub.done = !sub.done;

      saveCurrentUser(user);
      renderRoutineManager();
      renderDailyChecklist();
    }

    function removeHabitSubtask(routineId, subtaskId) {
      const user = getCurrentUser();
      if (!user) return;
      const item = user.routines.find(r => r.id === routineId);
      if (!item || !Array.isArray(item.subtasks)) return;

      item.subtasks = item.subtasks.filter(s => s.id !== subtaskId);
      saveCurrentUser(user);
      renderRoutineManager();
      renderDailyChecklist();
    }
    // =====================================================================
    // INTEGRAÇÃO COM O BACK-END NODE/VERCEL (/api/chat e /api/auth)
    // =====================================================================
    let nexusCsrfToken = localStorage.getItem('nexus_csrf_token') || '';

    async function callNexusAuthApi(payload) {
      const res = await fetch('/api/auth', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro na autenticação (HTTP ${res.status})`);
      }
      if (data.csrfToken) {
        nexusCsrfToken = data.csrfToken;
        localStorage.setItem('nexus_csrf_token', data.csrfToken);
      }
      return data;
    }

    async function callNexusChatApi({ messages, context, model = 'gemini-3.5-flash-lite' }) {
      const headers = { 'Content-Type': 'application/json' };
      if (nexusCsrfToken) headers['x-csrf-token'] = nexusCsrfToken;

      const res = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ messages, context, model })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Erro no servidor /api/chat (HTTP ${res.status})`);
      }
      return data;
    }
    // =========================================================================
    // 19. SINCRONIZAÇÃO DIRETA COM GOOGLE AGENDA VIA OAUTH
    // =========================================================================
    async function syncRoutineWithGoogleCalendar() {
      const user = getCurrentUser();
      if (!user || !Array.isArray(user.routines) || user.routines.length === 0) {
        showToast('Cadastre pelo menos um hábito na Agenda de Rotina antes de sincronizar.', null, 'warning');
        return;
      }

      const btn = document.getElementById('btn-sync-google-calendar');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Sincronizando...';
      }

      try {
        const res = await fetch('/api/calendar/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
                 body: JSON.stringify({
            routines: user.routines.map(r => ({
              id: r.id,
              title: r.title || r.name || 'Hábito',
              category: r.category || 'Geral',
              time: r.time || r.startTime || r.hour || r.horario || '08:00',
              endTime: r.endTime || r.endHour || '',
              daysOfWeek: Array.isArray(r.daysOfWeek) ? r.daysOfWeek : [1, 2, 3, 4, 5]
            })),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Fortaleza'
                 })
      });

        const data = await res.json().catch(() => ({}));
        
        if (res.status === 401 && data.needsAuth) {
          showToast('Redirecionando para autorizar o Google Agenda...', null, 'info');
          window.location.href = data.authUrl || '/api/calendar/connect';
          return;
        }

        if (!res.ok) {
          throw new Error(data.error || 'Falha ao sincronizar com Google Agenda.');
        }

        showToast(`✓ ${data.createdCount} hábito(s) sincronizado(s) no seu Google Agenda!`, null, 'success');
      } catch (err) {
        showToast(err.message || 'Erro ao conectar com Google Agenda.', null, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '📅 Sincronizar Google Agenda';
        }
      }
    }

    // Detecta retorno do OAuth do Google Agenda (?gcal=connected)
    (function checkGoogleCalendarOAuthReturn() {
      const params = new URLSearchParams(window.location.search);
      const gcalStatus = params.get('gcal');
      if (!gcalStatus) return;

      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);

      if (gcalStatus === 'connected') {
        setTimeout(() => {
          showToast('Google Agenda conectado! Enviando seus hábitos...', null, 'success');
          syncRoutineWithGoogleCalendar();
        }, 700);
      } else if (gcalStatus.startsWith('error')) {
        showToast('Não foi possível autorizar o Google Agenda. Verifique os escopos no Google Cloud.', null, 'warning');
      }
    })();
  
         // =========================================================================
    // 20. CENTRAL DE CONHECIMENTO & DICIONÁRIO NEXUS (COMPLETO E INTERATIVO)
    // =========================================================================
    const CATEGORIAS_CONHECIMENTO_NEXUS = [
      {
        id: 'inicio',
        titulo: 'Primeiros passos',
        desc: 'Introdução, navegação, projetos e atalhos.',
        icone: 'book-open',
        artigos: [
          {
            titulo: '1. Conhecendo a interface do Nexus',
            conteudo: 'O Nexus reúne chat inteligente, gestão de hábitos, controle financeiro e relatórios reais em um único painel. A barra lateral esquerda alterna entre as 6 áreas principais e concentra suas conversas e notebooks.',
            acaoLabel: 'Ir para Início & Chat',
            acaoJs: "closeSettings(); switchMainView('chat');"
          },
          {
            titulo: '2. Como iniciar uma conversa com o agente',
            conteudo: 'Na tela inicial, digite sua dúvida ou pedido na caixa central e pressione Enter. Você pode usar os botões de sugestão rápida acima do campo para consultar seu progresso ou organizar sua rotina.',
            acaoLabel: 'Abrir Chat',
            acaoJs: "closeSettings(); switchMainView('chat');"
          },
          {
            titulo: '3. Como criar e organizar projetos (Notebooks)',
            conteudo: 'Projetos funcionam como espaços temáticos com diretrizes personalizadas enviadas ao Gemini. Clique em "+ Adicionar notebook" na barra lateral ou acesse a aba Projetos para criar e vincular um contexto ao chat.',
            acaoLabel: 'Abrir Projetos',
            acaoJs: "closeSettings(); switchMainView('projetos');"
          },
          {
            titulo: '4. Como utilizar as abas principais',
            conteudo: 'Use "Agenda de Rotina" para hábitos e caixa de entrada, "Faturas do Cartão" para lançamentos mensais, "Painel" para acompanhar seu Streak e "Relatórios" para exportar resumos em PDF.',
            acaoLabel: 'Abrir Agenda',
            acaoJs: "closeSettings(); switchMainView('rotina');"
          },
          {
            titulo: '5. Como configurar suas preferências',
            conteudo: 'No menu Configurações (canto inferior esquerdo), você gerencia sua conta, ajusta o modelo do Gemini, ativa recursos de acessibilidade e exporta backups dos seus dados.',
            acaoLabel: 'Ir para Minha Conta',
            acaoJs: "switchSettingsTab('conta');"
          },
          {
            titulo: '6. Atalhos de teclado disponíveis',
            conteudo: 'Use Ctrl + K para abrir a Paleta de Comandos, Ctrl + U para anexar arquivos no chat, Ctrl + / para ver todos os atalhos, N para novo hábito, R para Revisão do Dia e teclas 1 a 6 para alternar entre as abas.',
            acaoLabel: 'Ver tabela de atalhos',
            acaoJs: "closeSettings(); openShortcutsModal();"
          }
        ]
      },
      {
        id: 'gemini',
        titulo: 'Agente Gemini',
        desc: 'Function Calling, memória, voz e documentos.',
        icone: 'message-square-text',
        artigos: [
          {
            titulo: 'Function Calling e Governança Humana',
            conteudo: 'O agente pode propor ações estruturadas (como criar hábitos, concluir tarefas ou registrar gastos), mas nunca altera nada sem exibir um Cartão de Confirmação para você clicar em "Autorizar ação".'
          },
          {
            titulo: 'Memória de conversa e Diretrizes de Projeto',
            conteudo: 'Cada conversa mantém o contexto recente das mensagens trocadas. Quando um Projeto (Notebook) está ativo, suas instruções personalizadas orientam o tom e o foco das respostas do Gemini.',
            acaoLabel: 'Gerenciar Projetos',
            acaoJs: "closeSettings(); switchMainView('projetos');"
          },
          {
            titulo: 'Tutorial: Como pedir para criar ou alterar tarefas',
            conteudo: 'Escreva naturalmente no chat, por exemplo: "Adicione estudar Java às 19:00 de segunda a sexta" ou "Registre um gasto de R$ 45 no mercado". Revise o cartão gerado e autorize com um clique.',
            acaoLabel: 'Testar no Chat',
            acaoJs: "closeSettings(); switchMainView('chat');"
          },
          {
            titulo: 'Tutorial: Como anexar e analisar documentos (PDF, DOCX, TXT)',
            conteudo: 'Clique no botão "+" no campo de mensagem (ou pressione Ctrl + U) para selecionar um arquivo. A extração de texto acontece localmente no seu navegador via PDF.js e Mammoth.js antes do envio.'
          },
          {
            titulo: 'Comunicação bilateral por voz e ditado',
            conteudo: 'Use o ícone de microfone para ditar mensagens ou ativar comandos de acessibilidade por voz (como "abrir rotina", "ativar alto contraste" ou "ler resposta").'
          },
          {
            titulo: 'Histórico de ações executadas',
            conteudo: 'Todas as ações propostas pelo Gemini que você autorizou ou cancelou ficam registradas na trilha de auditoria para transparência total.',
            acaoLabel: 'Abrir Histórico do Agente',
            acaoJs: "closeSettings(); openNexusHistoryModal();"
          }
        ]
      },
      {
        id: 'rotina',
        titulo: 'Rotina e produtividade',
        desc: 'Hábitos, Modo Dia Difícil, Foco, Streak e relatórios.',
        icone: 'calendar-check',
        artigos: [
          {
            titulo: 'Hábitos recorrentes e Caixa de Entrada',
            conteudo: 'Hábitos são atividades fixas com horário e dias da semana. Já a Caixa de Entrada serve para anotar tarefas rápidas sem horário definido, que depois podem ser promovidas para a agenda com um clique.',
            acaoLabel: 'Abrir Agenda de Rotina',
            acaoJs: "closeSettings(); switchMainView('rotina');"
          },
          {
            titulo: 'Linha do Tempo e Detecção de Janelas Livres',
            conteudo: 'Na aba Agenda de Rotina, alterne entre "Hoje" (que mostra o bloco atual e intervalos livres entre tarefas) e "Semana (Seg–Dom)" para uma visão panorâmica.',
            acaoLabel: 'Ver Linha do Tempo',
            acaoJs: "closeSettings(); switchMainView('rotina');"
          },
          {
            titulo: 'Streak (Sequência) e Escudo de Sequência',
            conteudo: 'O Streak conta quantos dias seguidos você concluiu pelo menos 1 hábito. No Painel, você recebe 1 Escudo por semana para proteger sua sequência em dias de imprevisto sem perder o progresso.',
            acaoLabel: 'Abrir Painel',
            acaoJs: "closeSettings(); switchMainView('painel');"
          },
          {
            titulo: 'Modo Foco (Pomodoro integrado)',
            conteudo: 'Clique em "▶ Foco" ao lado de qualquer atividade para iniciar ciclos de 25 minutos de concentração e pausas de 5 ou 15 minutos com aviso sonoro suave ao finalizar.'
          },
          {
            titulo: 'Modo Dia Difícil e Rotina Visual Passo a Passo',
            conteudo: 'Em dias de sobrecarga ou cansaço, o Modo Dia Difícil reduz o checklist para apenas 2 prioridades essenciais. O botão "Passo a Passo" no topo exibe uma tarefa por vez com pictograma e timer.',
            acaoLabel: 'Abrir Passo a Passo',
            acaoJs: "closeSettings(); toggleVisualRoutineModal();"
          },
          {
            titulo: 'Revisão do Dia e Relatórios Analíticos em PDF',
            conteudo: 'Use "Revisão do Dia" à noite para registrar seu nível de energia e mover pendências para amanhã. Na aba Relatórios, acompanhe a taxa individual por hábito e exporte um PDF limpo.',
            acaoLabel: 'Abrir Relatórios',
            acaoJs: "closeSettings(); switchMainView('relatorios');"
          }
        ]
      },
      {
        id: 'saude',
        titulo: 'Saúde e bem-estar',
        desc: 'Treinos, cargas, nutrição e bloqueio de alérgenos.',
        icone: 'heart-pulse',
        artigos: [
          {
            titulo: 'Gerador de Sugestão de Treino & Medidas Corporais',
            conteudo: 'Disponível na Agenda de Rotina ("Treino & Cargas"), permite registrar peso, altura e medidas corporais e gera uma divisão educativa adaptada a dores no joelho, lombar, ombro ou punho.',
            acaoLabel: 'Ir para Agenda de Rotina',
            acaoJs: "closeSettings(); switchMainView('rotina');"
          },
          {
            titulo: 'Sugestão Nutricional e Estimativa de Calorias',
            conteudo: 'Calcula uma estimativa educativa (equação Mifflin-St Jeor) fracionada entre 3 e 6 refeições diárias conforme sua rotina de exercícios, objetivo e tempo de preparo.',
            acaoLabel: 'Ir para Agenda de Rotina',
            acaoJs: "closeSettings(); switchMainView('rotina');"
          },
          {
            titulo: 'Bloqueio estruturado de 8 alérgenos',
            conteudo: 'O motor alimentar bloqueia automaticamente Ovo, Amendoim, Castanhas, Leite/Lactose, Glúten, Soja, Peixe e Frutos do mar — tratando amendoim (leguminosa) e castanhas (oleaginosas) separadamente.'
          },
          {
            titulo: 'Aviso educativo e acompanhamento profissional',
            conteudo: 'Todas as sugestões de treino e alimentação têm caráter estritamente informativo e possuem travas clínicas de segurança. Elas não substituem médicos, nutricionistas (CRN) ou profissionais de Educação Física (CREF).'
          }
        ]
      },
      {
        id: 'acessibilidade',
        titulo: 'Acessibilidade',
        desc: 'Alto contraste, dislexia, régua de leitura e VLibras.',
        icone: 'accessibility',
        artigos: [
          {
            titulo: 'Paletas de cores, Alto Contraste e Tamanho da Fonte',
            conteudo: 'Na aba Acessibilidade, você pode alternar entre Padrão Claro, Modo Escuro, Verde Suave, Sépia Calmo ou Alto Contraste, além de ajustar a escala de texto entre 85% e 135%.',
            acaoLabel: 'Abrir Acessibilidade',
            acaoJs: "switchSettingsTab('acessibilidade');"
          },
          {
            titulo: 'Fonte para dislexia (Lexend)',
            conteudo: 'Ativa a tipografia Lexend em toda a interface, projetada com espaçamento e formas de caracteres que reduzem o esforço visual e facilitam a fluência de leitura.',
            acaoLabel: 'Abrir Acessibilidade',
            acaoJs: "switchSettingsTab('acessibilidade');"
          },
          {
            titulo: 'Régua de leitura, Máscara de foco e Modo Calmo',
            conteudo: 'A Régua adiciona uma guia horizontal que acompanha o cursor; a Máscara escurece o restante da tela para evitar distrações; e o Modo Calmo desativa todas as animações.',
            acaoLabel: 'Abrir Acessibilidade',
            acaoJs: "switchSettingsTab('acessibilidade');"
          },
          {
            titulo: 'Leitor de interface, Voz em alta (TTS) e VLibras',
            conteudo: 'O Leitor de Interface narra botões e campos ao clicar ou navegar com Tab; o TTS lê respostas do chat em voz alta; e o VLibras ativa o intérprete virtual de Língua Brasileira de Sinais.',
            acaoLabel: 'Abrir Acessibilidade',
            acaoJs: "switchSettingsTab('acessibilidade');"
          }
        ]
      },
      {
        id: 'seguranca',
        titulo: 'Segurança e privacidade',
        desc: 'LGPD, consentimento, backups e criptografia.',
        icone: 'shield-check',
        artigos: [
          {
            titulo: 'Conformidade LGPD e Consentimento de Dados Sensíveis',
            conteudo: 'O Nexus segue a Lei nº 13.709/2018. Dados sensíveis de bem-estar (Art. 11) só são processados mediante consentimento explícito e nunca são vendidos ou compartilhados com anunciantes.',
            acaoLabel: 'Ler Política de Privacidade',
            acaoJs: "closeSettings(); openPrivacyPolicyModal();"
          },
          {
            titulo: 'Cookies essenciais, preferências e Armazenamento Local',
            conteudo: 'Utilizamos apenas cookies estritamente necessários para autenticação e proteção CSRF, além do LocalStorage do navegador para guardar seus hábitos, temas e preferências com agilidade.'
          },
          {
            titulo: 'Criptografia PBKDF2, Sessão e Autenticação OAuth',
            conteudo: 'Senhas locais são protegidas por derivação criptográfica PBKDF2 (600.000 iterações SHA-256) com salt exclusivo. O login com Google utiliza OAuth seguro com cookies HttpOnly e proteção CSRF.'
          },
          {
            titulo: 'Exportação, Restauração de Backups e Exclusão de Conta',
            conteudo: 'Pelo Art. 18 da LGPD, você pode baixar uma cópia completa em .json, restaurar backups mediante confirmação de senha ou excluir definitivamente sua conta na aba "Minha conta & LGPD".',
            acaoLabel: 'Ir para Minha Conta & LGPD',
            acaoJs: "switchSettingsTab('conta');"
          }
        ]
      }
    ];

    const TERMOS_DICIONARIO_NEXUS = [
      { termo: 'Function Calling', categoria: 'Agente Gemini', definicao: 'Permite que o agente Gemini proponha ações reais na sua rotina (criar tarefas, ajustar hábitos) mediante sua autorização explícita.' },
      { termo: 'Streak', categoria: 'Rotina', definicao: 'Contagem de dias consecutivos em que você concluiu pelo menos um hábito ativo, protegida pelo Escudo de Sequência.' },
      { termo: 'OAuth', categoria: 'Segurança', definicao: 'Protocolo seguro de autenticação que permite conectar sua conta Google sem expor sua senha diretamente ao aplicativo.' },
      { termo: 'LGPD', categoria: 'Privacidade', definicao: 'Lei Geral de Proteção de Dados (Lei nº 13.709/2018), que garante seu controle total sobre exportação, consentimento e exclusão de dados.' },
      { termo: 'TTS', categoria: 'Acessibilidade', definicao: 'Text-to-Speech: síntese de voz que lê respostas do agente e textos da interface em voz alta para apoio auditivo e cognitivo.' },
      { termo: 'LocalStorage', categoria: 'Armazenamento', definicao: 'Armazenamento local do navegador usado para salvar preferências de interface, acessibilidade e dados offline com rapidez.' },
      { termo: 'PBKDF2', categoria: 'Criptografia', definicao: 'Função de derivação criptográfica que protege senhas aplicando 600.000 iterações antes de validar qualquer acesso.' },
      { termo: 'CSRF', categoria: 'Segurança', definicao: 'Cross-Site Request Forgery: proteção que bloqueia comandos não autorizados enviados por sites externos em nome do usuário.' },
      { termo: 'API', categoria: 'Arquitetura', definicao: 'Interface de Programação de Aplicações que conecta o painel do Nexus aos serviços de inteligência artificial e sincronização.' },
      { termo: 'Token', categoria: 'Segurança & IA', definicao: 'Pode representar tanto uma chave temporária de autenticação segura quanto as unidades de texto processadas pelo Gemini.' },
      { termo: 'Frontend', categoria: 'Arquitetura', definicao: 'A parte visual e interativa do Nexus executada no seu navegador (HTML, CSS e JavaScript).' },
      { termo: 'Backend', categoria: 'Arquitetura', definicao: 'O servidor seguro (/api/chat, /api/auth) que valida sessões e comunica-se com a API do Google Gemini.' }
    ];

    let termoAtivoDicionarioNexus = 'Todos';

        const LUCIDE_SVGS_NEXUS = {
      'book-open': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
      'message-square-text': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8H7"/><path d="M17 12H7"/></svg>`,
      'calendar-check': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/></svg>`,
      'heart-pulse': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"/></svg>`,
      'accessibility': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="4" r="1"/><path d="m18 19 1-7-6 1"/><path d="m5 8 3-3 5.5 3-2.36 3.5"/><path d="M4.24 14.5a5 5 0 0 0 6.88 6"/><path d="M13.76 17.5a5 5 0 0 0-6.88-6"/></svg>`,
      'shield-check': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>`,
      'circle-play': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>`,
      'search': `<svg class="w-4 h-4 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`,
      'book-text': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8 11h8"/><path d="M8 7h6"/></svg>`,
      'circle-help': `<svg class="w-4 h-4 text-[#10B981] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>`,
      'arrow-left': `<svg class="w-3.5 h-3.5 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>`,
      'file-text': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`,
      'user-check': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>`,
      'credit-card': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg>`,
      'database': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/></svg>`,
      'eye': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>`,
      'download': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>`,
      'pencil': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>`,
      'trash-2': `<svg class="w-4 h-4 text-red-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>`,
          'scale': `<svg class="w-[21px] h-[21px] text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>`,
      'check-circle': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
      'chevron-down': `<svg class="w-4 h-4 text-[#94A3B8] transition-transform duration-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
      'alert-triangle': `<svg class="w-[21px] h-[21px] text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
      'folder-kanban': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/><path d="M8 10v4"/><path d="M12 10v2"/><path d="M16 10v6"/></svg>`,
      'external-link': `<svg class="w-3.5 h-3.5 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
      'lock': `<svg class="w-4 h-4 text-[#10B981]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`
    };

    function getLucideSvg(name) {
      return LUCIDE_SVGS_NEXUS[name] || '';
    }

    function inicializarAjudaEDicionario() {
      const grid = document.getElementById('help-categories-grid');
      const pills = document.getElementById('dictionary-pills-preview');
      if (grid) {
        grid.innerHTML = CATEGORIAS_CONHECIMENTO_NEXUS.map(cat => `
          <button type="button" onclick="abrirCategoriaConhecimento('${cat.id}')" class="flex items-start gap-4 rounded-2xl border border-[#2A2F3A] bg-[#14171D] hover:border-[#10B981]/60 p-5 text-left transition">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
          ${getLucideSvg(cat.icone)}
            </div>
            <div class="space-y-1.5">
              <h5 class="text-sm font-bold text-[#F8FAFC]">${escapeHtml(cat.titulo)}</h5>
              <p class="text-[11px] leading-relaxed text-[#94A3B8]">${escapeHtml(cat.desc)}</p>
              <span class="inline-block rounded-md border border-[#2A2F3A] bg-[#1A1D24] px-2 py-0.5 text-[10px] font-semibold text-[#94A3B8]">
                ${cat.artigos.length} artigos
              </span>
            </div>
          </button>
        `).join('');
      }
      if (pills) {
        pills.innerHTML = TERMOS_DICIONARIO_NEXUS.slice(0, 8).map(item => `
          <button type="button" onclick="abrirDicionario('${escapeHtml(item.termo)}')" class="inline-flex items-center gap-2 rounded-full border border-[#2A2F3A] bg-[#1A1D24] hover:border-[#10B981] px-3 py-1.5 text-[11px] font-medium text-[#F8FAFC] transition">
            <span class="h-1.5 w-1.5 rounded-full bg-[#10B981]"></span>
            <span>${escapeHtml(item.termo)}</span>
          </button>
        `).join('');
      }
      if (window.lucide) lucide.createIcons();
    }

    function abrirCategoriaConhecimento(catId) {
      const cat = CATEGORIAS_CONHECIMENTO_NEXUS.find(c => c.id === catId);
      if (!cat) return;

      document.getElementById('help-home-view')?.classList.add('hidden');
      document.getElementById('help-dictionary-view')?.classList.add('hidden');
      document.getElementById('help-category-view')?.classList.remove('hidden');

      const header = document.getElementById('help-category-header');
      const list = document.getElementById('help-articles-list');

      if (header) {
        header.innerHTML = `
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#172B27]">
         ${getLucideSvg(cat.icone)}
          </div>
          <div>
            <h4 class="text-sm font-bold text-[#F8FAFC]">${escapeHtml(cat.titulo)}</h4>
            <p class="text-[11px] text-[#94A3B8]">${escapeHtml(cat.desc)}</p>
          </div>
        `;
      }

      if (list) {
        list.innerHTML = cat.artigos.map(art => `
          <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 space-y-2.5">
            <h5 class="text-sm font-bold text-[#F8FAFC]">${escapeHtml(art.titulo)}</h5>
            <p class="text-xs leading-relaxed text-[#94A3B8]">${escapeHtml(art.conteudo)}</p>
            ${art.acaoLabel ? `
              <div class="pt-1">
                <button type="button" onclick="${art.acaoJs}" class="inline-flex items-center gap-1.5 rounded-xl border border-[#10B981]/40 bg-[#172B27] hover:bg-[#10B981] px-3 py-1.5 text-[11px] font-bold text-[#34D399] hover:text-[#0F1115] transition">
                  <span>${escapeHtml(art.acaoLabel)}</span>
                  <span>→</span>
                </button>
              </div>
            ` : ''}
          </div>
        `).join('');
      }

      if (window.lucide) lucide.createIcons();
    }

    function abrirDicionario(termoSelecionado = 'Todos') {
      termoAtivoDicionarioNexus = termoSelecionado;
      document.getElementById('help-home-view')?.classList.add('hidden');
      document.getElementById('help-category-view')?.classList.add('hidden');
      document.getElementById('help-dictionary-view')?.classList.remove('hidden');
      renderizarTelaDicionarioNexus(document.getElementById('help-search-input')?.value || '');
      if (window.lucide) lucide.createIcons();
    }

    function voltarParaAjudaHome() {
      document.getElementById('help-dictionary-view')?.classList.add('hidden');
      document.getElementById('help-category-view')?.classList.add('hidden');
      document.getElementById('help-home-view')?.classList.remove('hidden');
      const input = document.getElementById('help-search-input');
      if (input) input.value = '';
    }

    function renderizarTelaDicionarioNexus(filtroTexto = '') {
      const pillsContainer = document.getElementById('dictionary-filter-pills');
      const cardsGrid = document.getElementById('dictionary-cards-grid');
      if (!pillsContainer || !cardsGrid) return;

      const todosTermos = ['Todos', ...TERMOS_DICIONARIO_NEXUS.map(t => t.termo)];
      pillsContainer.innerHTML = todosTermos.map(nome => {
        const ativo = termoAtivoDicionarioNexus === nome;
        return `
          <button type="button" onclick="abrirDicionario('${escapeHtml(nome)}')" class="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
            ativo
              ? 'border-[#10B981] bg-[#172B27] text-[#F8FAFC]'
              : 'border-[#2A2F3A] bg-[#14171D] text-[#94A3B8] hover:border-[#10B981]/60 hover:text-[#F8FAFC]'
          }">
            ${ativo ? '<span class="h-1.5 w-1.5 rounded-full bg-[#10B981]"></span>' : ''}
            <span>${escapeHtml(nome)}</span>
          </button>
        `;
      }).join('');

      const busca = normalizeText(filtroTexto.trim());
      const filtrados = TERMOS_DICIONARIO_NEXUS.filter(item =>
        !busca ||
        normalizeText(item.termo).includes(busca) ||
        normalizeText(item.definicao).includes(busca) ||
        normalizeText(item.categoria).includes(busca)
      );

      filtrados.sort((a, b) => (a.termo === termoAtivoDicionarioNexus ? -1 : b.termo === termoAtivoDicionarioNexus ? 1 : 0));

      cardsGrid.innerHTML = filtrados.map(item => {
        const destacado = item.termo === termoAtivoDicionarioNexus;
        return `
          <div class="rounded-2xl border p-4 transition ${destacado ? 'border-[#10B981] bg-[#14171D]' : 'border-[#2A2F3A] bg-[#14171D]'}">
            <div class="mb-2 flex items-center justify-between gap-2">
              <h5 class="text-sm font-bold text-[#F8FAFC]">${escapeHtml(item.termo)}</h5>
              <span class="rounded-md px-2 py-0.5 text-[10px] font-semibold ${destacado ? 'bg-[#172B27] text-[#34D399]' : 'bg-[#1A1D24] text-[#94A3B8]'}">
                ${escapeHtml(item.categoria)}
              </span>
            </div>
            <p class="text-[11px] leading-relaxed text-[#94A3B8]">${escapeHtml(item.definicao)}</p>
          </div>
        `;
      }).join('');
    }

    function filtrarAjudaEDicionario(valor) {
      const busca = normalizeText(valor.trim());
      if (!busca) {
        voltarParaAjudaHome();
        return;
      }

      const dictView = document.getElementById('help-dictionary-view');
      if (dictView && !dictView.classList.contains('hidden')) {
        renderizarTelaDicionarioNexus(valor);
        return;
      }

      // Busca simultânea nos artigos de todas as 6 categorias e no Dicionário
      const artigosEncontrados = [];
      CATEGORIAS_CONHECIMENTO_NEXUS.forEach(cat => {
        cat.artigos.forEach(art => {
          if (normalizeText(art.titulo).includes(busca) || normalizeText(art.conteudo).includes(busca)) {
            artigosEncontrados.push({ ...art, categoriaNome: cat.titulo });
          }
        });
      });

      const termosEncontrados = TERMOS_DICIONARIO_NEXUS.filter(t =>
        normalizeText(t.termo).includes(busca) || normalizeText(t.definicao).includes(busca)
      );

      document.getElementById('help-home-view')?.classList.add('hidden');
      document.getElementById('help-dictionary-view')?.classList.add('hidden');
      document.getElementById('help-category-view')?.classList.remove('hidden');

      const header = document.getElementById('help-category-header');
      const list = document.getElementById('help-articles-list');

      if (header) {
        header.innerHTML = `
          <div>
            <h4 class="text-sm font-bold text-[#F8FAFC]">Resultados da busca por "${escapeHtml(valor)}"</h4>
            <p class="text-[11px] text-[#94A3B8]">${artigosEncontrados.length} artigo(s) e ${termosEncontrados.length} termo(s) encontrado(s).</p>
          </div>
        `;
      }

      if (list) {
        if (!artigosEncontrados.length && !termosEncontrados.length) {
          list.innerHTML = `<div class="rounded-2xl border border-dashed border-[#2A2F3A] bg-[#14171D] p-6 text-center text-xs text-[#94A3B8]">Nenhum resultado encontrado para "${escapeHtml(valor)}".</div>`;
          return;
        }

        const htmlArtigos = artigosEncontrados.map(art => `
          <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-4 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <h5 class="text-sm font-bold text-[#F8FAFC]">${escapeHtml(art.titulo)}</h5>
              <span class="rounded-md bg-[#172B27] px-2 py-0.5 text-[10px] font-semibold text-[#34D399]">${escapeHtml(art.categoriaNome)}</span>
            </div>
            <p class="text-xs leading-relaxed text-[#94A3B8]">${escapeHtml(art.conteudo)}</p>
            ${art.acaoLabel ? `<button type="button" onclick="${art.acaoJs}" class="inline-flex items-center gap-1.5 rounded-xl border border-[#10B981]/40 bg-[#172B27] hover:bg-[#10B981] px-3 py-1.5 text-[11px] font-bold text-[#34D399] hover:text-[#0F1115] transition">${escapeHtml(art.acaoLabel)} →</button>` : ''}
          </div>
        `).join('');

        const htmlTermos = termosEncontrados.map(t => `
          <div class="rounded-2xl border border-[#10B981]/40 bg-[#14171D] p-4 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <h5 class="text-sm font-bold text-[#F8FAFC]">📘 ${escapeHtml(t.termo)}</h5>
              <span class="rounded-md bg-[#1A1D24] px-2 py-0.5 text-[10px] font-semibold text-[#94A3B8]">Dicionário • ${escapeHtml(t.categoria)}</span>
            </div>
            <p class="text-xs leading-relaxed text-[#94A3B8]">${escapeHtml(t.definicao)}</p>
          </div>
        `).join('');

        list.innerHTML = htmlArtigos + htmlTermos;
      }
    }

       // =========================================================================
    // 21. FUNÇÕES DA CENTRAL DE PRIVACIDADE E CONTROLE DE DADOS
    // =========================================================================
    function mostrarDetalhesCategoriaPrivacidade(categoria) {
      const box = document.getElementById('privacy-category-detail-box');
      const user = getCurrentUser();
      if (!box) return;

      const detalhes = {
        conta: {
          titulo: 'Detalhes: Conta & Autenticação',
          onde: serverAuthenticatedUser ? 'Banco PostgreSQL (Neon) + Cookie HttpOnly de sessão' : 'Armazenamento local criptografado (PBKDF2 600.000 iterações)',
          dados: user ? `Nome (${user.name}), e-mail (${user.email}) e registro de consentimento LGPD.` : 'Dados cadastrais básicos e credenciais.',
          finalidade: 'Autenticar seu acesso com segurança, proteger rotas contra CSRF e vincular seus dados à sua conta.'
        },
        rotina: {
          titulo: 'Detalhes: Rotina & Produtividade',
          onde: serverAuthenticatedUser ? 'Sincronizado no Neon PostgreSQL e em cache no navegador' : 'LocalStorage do navegador',
          dados: `${(user?.routines || []).length} hábito(s), ${(user?.projects || []).length} projeto(s) e ${(user?.conversations || []).length} conversa(s).`,
          finalidade: 'Organizar sua agenda diária, calcular sequências (Streak) e fornecer contexto ao Agente Gemini quando solicitado.'
        },
        financeiro: {
          titulo: 'Detalhes: Dados Financeiros',
          onde: 'Exclusivamente no armazenamento local deste navegador (nunca enviado a terceiros)',
          dados: `${(financeData?.transactions || []).length} lançamento(s) registrado(s) e limite mensal configurado. O Nexus não solicita número completo, CVV ou senha de cartão.`,
          finalidade: 'Permitir o acompanhamento pessoal de gastos mensais e assinaturas recorrentes.'
        },
        saude: {
          titulo: 'Detalhes: Saúde & Bem-estar (LGPD Art. 11)',
          onde: 'Armazenamento local mediante consentimento explícito no formulário',
          dados: `${user?.workoutPlan ? 'Plano de treino ativo' : 'Nenhum treino ativo'} • ${user?.dietData ? 'Sugestão alimentar ativa' : 'Nenhuma sugestão alimentar ativa'}.`,
          finalidade: 'Aplicar filtros de segurança clínica (bloqueio de 8 alérgenos e adaptação a dores articulares) com finalidade estritamente educativa.'
        }
      };

      const info = detalhes[categoria];
      if (!info) return;

      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <h5 class="text-xs font-bold text-[#34D399]">${escapeHtml(info.titulo)}</h5>
          <button type="button" onclick="document.getElementById('privacy-category-detail-box').classList.add('hidden')" class="text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]">Fechar ✕</button>
        </div>
        <p class="text-[11px] text-[#94A3B8]"><strong class="text-[#F8FAFC]">Onde fica armazenado:</strong> ${escapeHtml(info.onde)}</p>
        <p class="text-[11px] text-[#94A3B8]"><strong class="text-[#F8FAFC]">Registros atuais:</strong> ${escapeHtml(info.dados)}</p>
        <p class="text-[11px] text-[#94A3B8]"><strong class="text-[#F8FAFC]">Finalidade:</strong> ${escapeHtml(info.finalidade)}</p>
      `;
    }

    function alternarPreferenciaCookiePrivacidade() {
      const novoNivel = prefs.cookieConsent === 'essential' ? 'all' : 'essential';
      saveCookiePreferences(novoNivel);
      switchSettingsTab('privacidade');
    }

    function alternarAcessibilidadeRapidaPrivacidade() {
      const hasCustomAcc = Boolean(
        prefs.highContrast ||
        prefs.dyslexiaFont ||
        prefs.readingRuler ||
        prefs.readingMask ||
        prefs.calmMode ||
        prefs.ttsEnabled ||
        prefs.screenReaderAssist ||
        prefs.vlibrasEnabled ||
        prefs.fontScale !== 1
      );

      if (hasCustomAcc) {
        const keepConsent = prefs.cookieConsent;
        prefs = { ...DEFAULT_PREFS, cookieConsent: keepConsent };
        savePrefs();
        showToast('Preferências de acessibilidade restauradas para o padrão.', null, 'info');
      } else {
        switchSettingsTab('acessibilidade');
        showToast('Escolha os recursos inclusivos que deseja ativar.', null, 'info');
        return;
      }
      switchSettingsTab('privacidade');
    }
        // =========================================================================
    // 22. CENTRAL JURÍDICA: DIREITOS LGPD (ARTS. 17, 18 E 20) & TERMOS POR MÓDULO
    // =========================================================================
    const DIREITOS_LGPD_NEXUS = [
      {
        id: 'confirmacao',
        titulo: 'Confirmação',
        resumo: 'Saber se seus dados estão sendo tratados.',
        artigo: 'Art. 18, I — LGPD',
        explicacao: 'Você tem o direito de confirmar a existência de tratamento de dados pessoais vinculados à sua conta, tanto no armazenamento local do navegador quanto no servidor autenticado.',
        acaoLabel: 'Ver visão geral dos dados',
        acaoJs: "switchSettingsTab('privacidade');"
      },
      {
        id: 'acesso',
        titulo: 'Acesso',
        resumo: 'Consultar seus dados pessoais.',
        artigo: 'Art. 18, II — LGPD',
        explicacao: 'Você pode consultar diretamente nos módulos do aplicativo (Minha Conta, Agenda de Rotina, Projetos e Faturas) todas as informações cadastradas em seu perfil.',
        acaoLabel: 'Ir para Minha conta & LGPD',
        acaoJs: "switchSettingsTab('conta');"
      },
      {
        id: 'correcao',
        titulo: 'Correção',
        resumo: 'Solicitar correção de informações incorretas.',
        artigo: 'Art. 18, III — LGPD',
        explicacao: 'Caso algum dado esteja incompleto, inexato ou desatualizado, você pode editá-lo diretamente no aplicativo (nome de exibição, hábitos, projetos ou lançamentos financeiros).',
        acaoLabel: 'Editar perfil agora',
        acaoJs: "switchSettingsTab('conta'); setTimeout(() => editCurrentUserNamePrompt(), 120);"
      },
      {
        id: 'anonimizacao',
        titulo: 'Anonimização',
        resumo: 'Bloqueio ou eliminação de dados excessivos.',
        artigo: 'Art. 18, IV — LGPD',
        explicacao: 'Quando aplicável, você pode solicitar ou realizar o bloqueio ou remoção de registros desnecessários ou tratados em desconformidade com a finalidade informada.',
        acaoLabel: 'Gerenciar categorias de dados',
        acaoJs: "switchSettingsTab('privacidade');"
      },
      {
        id: 'eliminacao',
        titulo: 'Eliminação',
        resumo: 'Solicitar exclusão nas hipóteses legais.',
        artigo: 'Art. 18, VI — LGPD',
        explicacao: 'Você pode excluir registros individuais (conversas, hábitos, planos de saúde) ou solicitar a exclusão definitiva da sua conta e dados locais, ressalvadas hipóteses legais de guarda.',
        acaoLabel: 'Ir para Zona de Perigo',
        acaoJs: "switchSettingsTab('conta');"
      },
      {
        id: 'portabilidade',
        titulo: 'Portabilidade',
        resumo: 'Transferência estruturada dos seus dados.',
        artigo: 'Art. 18, V — LGPD',
        explicacao: 'O Nexus oferece exportação estruturada em formato JSON para backup e transferência pessoal, observadas as normas técnicas aplicáveis e a proteção de segredos comerciais.',
        acaoLabel: 'Exportar backup (.json)',
        acaoJs: "exportUserBackupJSON();"
      },
      {
        id: 'revogacao',
        titulo: 'Revogação',
        resumo: 'Revogar consentimentos a qualquer momento.',
        artigo: 'Art. 18, IX — LGPD',
        explicacao: 'Quando o tratamento utilizar o consentimento como base legal (como cookies opcionais ou dados sensíveis de saúde), você pode revogá-lo de forma gratuita e facilitada.',
        acaoLabel: 'Gerenciar consentimentos',
        acaoJs: "switchSettingsTab('privacidade');"
      },
      {
        id: 'informacao',
        titulo: 'Informação',
        resumo: 'Saber com quem os dados são compartilhados.',
        artigo: 'Art. 18, VII e VIII — LGPD',
        explicacao: 'Você tem direito a informações claras sobre entidades públicas e privadas com as quais o controlador realiza uso compartilhado de dados (como o provedor da API de IA durante o chat) e sobre as consequências de não consentir.',
        acaoLabel: 'Ver integrações',
        acaoJs: "switchSettingsTab('privacidade');"
      }
    ];

    const TERMOS_MODULOS_NEXUS = [
      {
        id: 'mod-produtividade',
        titulo: 'Projetos e Produtividade (Agenda, Hábitos e Relatórios)',
        icone: 'folder-kanban',
        itens: [
          'O usuário é responsável pelo conteúdo dos hábitos, tarefas, projetos e anotações cadastrados na plataforma.',
          'Os relatórios analíticos e indicadores de Streak refletem exclusivamente os registros marcados pelo próprio usuário.',
          'A disponibilidade da sincronização depende de conexão com a internet e do funcionamento regular dos serviços de hospedagem e banco de dados.'
        ]
      },
      {
        id: 'mod-saude',
        titulo: 'Saúde e Bem-estar (Treino & Sugestão Nutricional)',
        icone: 'heart-pulse',
        itens: [
          'As sugestões de exercícios, cargas e distribuição alimentar possuem caráter estritamente educativo e organizacional.',
          'Embora existam filtros para alérgenos e adaptações para dores articulares, o algoritmo não realiza avaliação clínica individualizada.',
          'O uso deste módulo não substitui consulta, diagnóstico ou prescrição de médicos, nutricionistas (CRN) ou profissionais de Educação Física (CREF).'
        ]
      },
      {
        id: 'mod-financeiro',
        titulo: 'Gestão Financeira (Faturas e Gastos)',
        icone: 'credit-card',
        itens: [
          'Destina-se exclusivamente ao controle pessoal e manual de despesas, assinaturas e limites mensais.',
          'O usuário é integralmente responsável pela conferência e precisão dos valores lançados; o sistema não realiza integração bancária oficial nem auditoria contábil.',
          'Não insira números completos de cartão de crédito, códigos de segurança (CVV) ou senhas bancárias em nenhum campo do aplicativo.'
        ]
      },
      {
        id: 'mod-gemini',
        titulo: 'Agente Gemini (IA Generativa e Function Calling)',
        icone: 'message-square-text',
        itens: [
          'As mensagens e trechos de documentos anexados (PDF, DOCX, TXT) são processados por modelos de linguagem para gerar respostas contextuais.',
          'Ações que alteram sua rotina ou lançamentos exigem autorização explícita por meio do Cartão de Confirmação.',
          'Modelos de inteligência artificial podem gerar respostas imprecisas ou desatualizadas; valide sempre informações críticas antes de agir.'
        ]
      }
    ];

    function inicializarCentralJuridicaLgpd() {
      const rightsGrid = document.getElementById('lgpd-rights-grid');
      const modulesBox = document.getElementById('lgpd-modules-accordion');

      if (rightsGrid) {
        rightsGrid.innerHTML = DIREITOS_LGPD_NEXUS.map(dir => `
          <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] p-3.5 flex flex-col justify-between gap-2.5">
            <div class="space-y-1">
              <div class="flex items-center gap-1.5">
                ${getLucideSvg('check-circle')}
                <h5 class="text-xs font-bold text-[#F8FAFC]">${escapeHtml(dir.titulo)}</h5>
              </div>
              <p class="text-[11px] text-[#94A3B8] leading-snug">${escapeHtml(dir.resumo)}</p>
            </div>
            <button
              type="button"
              onclick="mostrarDetalheDireitoLgpd('${dir.id}')"
              class="self-start text-[11px] font-semibold text-[#34D399] hover:underline"
            >
              Saiba mais
            </button>
          </div>
        `).join('');
      }

      if (modulesBox) {
        modulesBox.innerHTML = TERMOS_MODULOS_NEXUS.map((mod, idx) => `
          <div class="rounded-2xl border border-[#2A2F3A] bg-[#14171D] overflow-hidden">
            <button
              type="button"
              onclick="alternarModuloTermosLgpd('${mod.id}')"
              aria-expanded="${idx === 0 ? 'true' : 'false'}"
              class="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#1A1D24]/60 transition"
            >
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="shrink-0">${getLucideSvg(mod.icone)}</span>
                <span class="text-xs font-bold text-[#F8FAFC] truncate">${escapeHtml(mod.titulo)}</span>
              </div>
              <span id="chev-${mod.id}" class="shrink-0 ${idx === 0 ? 'rotate-180' : ''} transition-transform duration-200">
                ${getLucideSvg('chevron-down')}
              </span>
            </button>
            <div id="body-${mod.id}" class="${idx === 0 ? '' : 'hidden'} px-4 pb-4 pt-1 border-t border-[#2A2F3A]">
              <ul class="space-y-1.5 text-[11px] text-[#94A3B8] leading-relaxed pt-2">
                ${mod.itens.map(item => `<li>• ${escapeHtml(item)}</li>`).join('')}
              </ul>
            </div>
          </div>
        `).join('');
      }
    }

    function mostrarDetalheDireitoLgpd(id) {
      const box = document.getElementById('lgpd-right-detail-box');
      const dir = DIREITOS_LGPD_NEXUS.find(d => d.id === id);
      if (!box || !dir) return;

      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h5 class="text-xs font-bold text-[#34D399]">Direito de ${escapeHtml(dir.titulo)}</h5>
            <span class="rounded-md bg-[#172B27] px-2 py-0.5 text-[10px] font-semibold text-[#34D399]">${escapeHtml(dir.artigo)}</span>
          </div>
          <button type="button" onclick="document.getElementById('lgpd-right-detail-box').classList.add('hidden')" class="text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]">Fechar ✕</button>
        </div>
        <p class="text-[11px] text-[#CBD5E1] leading-relaxed">${escapeHtml(dir.explicacao)}</p>
        ${dir.acaoLabel ? `
          <div class="pt-1">
            <button type="button" onclick="${dir.acaoJs}" class="inline-flex items-center gap-1.5 rounded-xl border border-[#10B981]/40 bg-[#172B27] hover:bg-[#10B981] px-3 py-1.5 text-[11px] font-bold text-[#34D399] hover:text-[#0F1115] transition">
              <span>${escapeHtml(dir.acaoLabel)}</span>
              <span>→</span>
            </button>
          </div>
        ` : ''}
      `;
    }

    function alternarModuloTermosLgpd(modId) {
      const body = document.getElementById(`body-${modId}`);
      const chev = document.getElementById(`chev-${modId}`);
      if (!body) return;
      const willOpen = body.classList.contains('hidden');
      body.classList.toggle('hidden', !willOpen);
      if (chev) chev.classList.toggle('rotate-180', willOpen);
    }

    function abrirDocumentoJuridicoResumo(tipo) {
      const box = document.getElementById('lgpd-doc-reader-box');
      if (!box) return;

      const docs = {
        termos: {
          titulo: 'Resumo dos Termos de Uso do Nexus',
          texto: 'O acesso ao Nexus é pessoal e intransferível. O usuário compromete-se a utilizar a plataforma de forma lícita, sem tentar contornar limites técnicos, injetar comandos maliciosos ou inserir dados sensíveis de terceiros sem base legal. As funcionalidades podem passar por atualizações contínuas para melhoria de segurança e acessibilidade.'
        },
        sensiveis: {
          titulo: 'Diretrizes de Tratamento de Dados Sensíveis (Art. 11)',
          texto: 'Os dados de saúde e nutrição são coletados exclusivamente quando o usuário opta por utilizar os geradores educativos na Agenda de Rotina, mediante consentimento destacado. Esses dados não são utilizados para tomada de decisão automatizada com efeitos jurídicos nem compartilhados com terceiros.'
        },
        seguranca: {
          titulo: 'Práticas Técnicas de Segurança da Informação',
          texto: 'O Nexus adota derivação criptográfica PBKDF2 (600.000 iterações SHA-256) com salt exclusivo para credenciais locais, cookies de sessão com flags de segurança e proteção contra CSRF nas rotas de API. Recomenda-se manter o navegador atualizado e não compartilhar seu dispositivo desbloqueado.'
        },
        ia: {
          titulo: 'Política de Uso de Inteligência Artificial (Google Gemini)',
          texto: 'Ao interagir com o chat, o prompt e o contexto mínimo necessário são enviados ao servidor para processamento pelo modelo Gemini. O mecanismo de Function Calling opera sob governança humana: nenhuma alteração na agenda ou nos gastos é gravada sem confirmação explícita do usuário.'
        }
      };

      const doc = docs[tipo];
      if (!doc) return;

      box.classList.remove('hidden');
      box.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <h5 class="text-xs font-bold text-[#34D399]">${escapeHtml(doc.titulo)}</h5>
          <button type="button" onclick="document.getElementById('lgpd-doc-reader-box').classList.add('hidden')" class="text-[11px] text-[#94A3B8] hover:text-[#F8FAFC]">Fechar ✕</button>
        </div>
        <p class="text-[11px] text-[#CBD5E1] leading-relaxed">${escapeHtml(doc.texto)}</p>
      `;
    }
