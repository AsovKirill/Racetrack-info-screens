(function (global) {
  'use strict';

  /**
   * Tiny selector helper scoped to a root
   */
  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  /**
   * Inject Krub font if not already present (idempotent)
   */
  function ensureKrubFont() {
    if (document.querySelector('link[href*="fonts.googleapis.com"][href*="Krub"]')) return;

    const l1 = document.createElement('link');
    l1.rel = 'preconnect';
    l1.href = 'https://fonts.googleapis.com';

    const l2 = document.createElement('link');
    l2.rel = 'preconnect';
    l2.href = 'https://fonts.gstatic.com';
    l2.crossOrigin = '';

    const l3 = document.createElement('link');
    l3.rel = 'stylesheet';
    l3.href = 'https://fonts.googleapis.com/css2?family=Krub:wght@300;400;500;600;700&display=swap';

    document.head.append(l1, l2, l3);
  }

  /**
   * Fetch and parse the overlay template.
   * Returns the gate root element (e.g., #auth-gate) detached from DOM.
   */
  async function loadTemplate(templatePath) {
    const res = await fetch(templatePath || '/auth/auth.html', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Failed to load auth template (${res.status})`);
    const html = await res.text();

    // Use a detached wrapper so we can extract the gate element and avoid duplicate IDs in the DOM
    const wrapper = document.createElement('div');
    wrapper.innerHTML = html.trim();

    const gate = wrapper.querySelector('#auth-gate');
    if (!gate) throw new Error('Auth template missing root element with id="auth-gate"');

    return gate; // still detached
  }

  function showError(el, msg) {
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    el.setAttribute('aria-live', 'polite');
  }

  function hideError(el) {
    if (!el) return;
    el.style.display = 'none';
    el.textContent = '';
  }

  /**
   * Validate basic options and provide sensible defaults
   */
  function normalizeOptions(opts) {
    const {
      role,
      mount,
      hero,
      onReady,
      onError,
      templatePath,
      socketOptions
    } = opts || {};

    if (!role || typeof role !== 'string') {
      throw new Error('initAuth: "role" is required (string).');
    }

    // Default socket options; caller can override
    const defaultSocketOptions = {
      autoConnect: false,
      transports: ['websocket'],
      
    };

    return {
      role,
      mount: mount || document.body,
      hero: hero || null,
      templatePath: templatePath || '/auth/auth.html',
      onReady: typeof onReady === 'function' ? onReady : null,
      onError: typeof onError === 'function' ? onError : function () {},
      socketOptions: Object.assign({}, defaultSocketOptions, socketOptions || {})
    };
  }

  /**
   * Initialize the auth overlay. Returns a Promise that resolves with the authenticated socket.
   */
  async function initAuth(userOptions) {
    if (!global.io) {
      throw new Error('Socket.IO client not found. Include /socket.io/socket.io.js before /auth/auth.js');
    }

    const opts = normalizeOptions(userOptions);

    ensureKrubFont();

    // Build overlay from template
    let gate;
    try {
      gate = await loadTemplate(opts.templatePath);
    } catch (e) {
      // Fail early and loudly
      console.error('[auth] template error:', e);
      opts.onError('template');
      throw e;
    }

    // Mount into DOM
    const host = opts.mount;
    host.appendChild(gate);

    // Scope all queries to the gate root to avoid ID collisions
    const heroImg = $('.auth-hero img', gate);
    if (opts.hero && heroImg) heroImg.src = opts.hero;

    const errorBox = $('#auth-error', gate);
    const input    = $('#auth-key', gate);
    const btn      = $('#auth-submit', gate);

    if (!input || !btn) {
      const err = new Error('Auth template missing #auth-key or #auth-submit elements');
      opts.onError('template-elements');
      throw err;
    }

    // Prepare socket (lazy connect)
    const socket = global.io(opts.socketOptions);

    // Basic connection error feedback
    socket.on('connect_error', (err) => {
      console.warn('[auth] connect_error', err && err.message);
      showError(errorBox, 'Connection error: unable to reach server.');
    });

    // Promise wrapper so consumers can await initAuth()
    let resolver;
    const done = new Promise((resolve) => { resolver = resolve; });

    // Prevent duplicate submits
    let submitting = false;

    async function submit() {
      if (submitting) return;
      hideError(errorBox);

      const key = (input.value || '').trim();
      if (!key) {
        showError(errorBox, 'Please enter the access key.');
        input.focus();
        return;
      }

      submitting = true;
      btn.disabled = true;

      try {
        if (!socket.connected) socket.connect();

        
        const t0 = performance.now();
        console.log('[auth] ▶ sending auth:request at', t0.toFixed(1), 'ms');

        
        socket.timeout(5000).emit('auth:request', { role: opts.role, key }, (err, res) => {
          const t1 = performance.now();
          console.log('[auth] ◀ reply for auth:request at', t1.toFixed(1), 'ms', 'delay =', (t1 - t0).toFixed(1), 'ms');

          submitting = false;
          btn.disabled = false;

          if (err) {
            showError(errorBox, 'Timeout: no reply from server.');
            opts.onError('timeout');
            return;
          }

          if (!res || res.ok !== true) {
            const reason = (res && res.reason) ? String(res.reason) : 'Invalid key';
            showError(errorBox, reason);
            opts.onError(reason);
            return;
          }

          // Success: remove overlay and hand over authenticated socket
          try {
            gate.remove();
          } catch (_) {
            
          }

          if (opts.onReady) {
            try { opts.onReady(socket); } catch (cbErr) { console.error('[auth] onReady error:', cbErr); }
          }
          resolver(socket);
        });
      } catch (e) {
        submitting = false;
        btn.disabled = false;
        showError(errorBox, 'Unexpected error. Please try again.');
        console.error('[auth] submit error:', e);
        opts.onError('client-error');
      }
    }

    // Wire up events
    btn.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
      if (e.key === 'Escape') {
        
        input.value = '';
        hideError(errorBox);
      }
    });

    // Autofocus on load (non-blocking)
    setTimeout(() => {
      try { input.focus(); } catch (_) {}
    }, 0);

    // Return a promise that resolves with the authenticated socket
    return done;
  }

  // Expose to global namespace
  global.initAuth = initAuth;

})(window);
