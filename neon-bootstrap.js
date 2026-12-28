/*
 * OBSCURMATH Neon production client.
 * This branch uses the Neon production branch.
 * Database queries retain the existing .from() / .rpc() API.
 */
// Cache-busting version uses semantic versioning (MAJOR.MINOR.PATCH).
// Major: +1 and reset the others; minor: +1 and reset patch; patch: +1.
const ASSET_VERSION = "1.3.3";
const SDK_URL = "https://esm.sh/@neon/neon-js@0.10.3?bundle";

const NEON_AUTH_URL =
  "https://ep-silent-thunder-biyiqf6t.neonauth.c-5.ap-southeast-1.aws.neon.tech/neondb/auth";
const NEON_DATA_API_URL =
  "https://ep-silent-thunder-biyiqf6t.apirest.c-5.ap-southeast-1.aws.neon.tech/neondb/rest/v1";

function showStartupError(error) {
  console.error("OBSCURMATH Neon startup error:", error);
  document.documentElement.dataset.authReady = "true";
  const notice = document.createElement("div");
  notice.className = "card";
  notice.setAttribute("role", "alert");
  notice.textContent =
    "OBSCURMATH could not connect to the Neon production backend. Check your internet connection and reload the page.";
  (document.querySelector("main") || document.body).prepend(notice);
}

try {
  const { createClient } = await import(SDK_URL);
  const neonClient = createClient({
    auth: { url: NEON_AUTH_URL, allowAnonymous: true },
    dataApi: { url: NEON_DATA_API_URL }
  });
  const neonAuth = neonClient.auth;

  const authFacade = {
    async getSession() {
      try {
        const result = await neonAuth.getSession();
        return { data: { session: result.data?.session ?? null }, error: result.error ?? null };
      } catch (error) {
        return { data: { session: null }, error };
      }
    },
    async getUser() {
      try {
        const result = await neonAuth.getSession();
        return { data: { user: result.data?.user ?? null }, error: result.error ?? null };
      } catch (error) {
        return { data: { user: null }, error };
      }
    },
    async signUp({ email, password, options = {} }) {
      try {
        const result = await neonAuth.signUp.email({
          email, password,
          name: options.data?.username || options.data?.displayName || "OBSCURMATH Member"
        });

        // Do not swallow Better Auth sign-up errors (for example, an email
        // that already has an account). They must reach auth.js before the
        // verification-code section is shown.
        if (result.error) {
          return { data: { user: null, session: null }, error: result.error };
        }

        const sessionResult = await neonAuth.getSession();
        return {
          data: {
            user: result.data?.user ?? sessionResult.data?.user ?? null,
            session: sessionResult.data?.session ?? null
          },
          error: sessionResult.error ?? null
        };
      } catch (error) {
        return { data: { user: null, session: null }, error };
      }
    },
    async signInWithPassword({ email, password }) {
      try {
        const result = await neonAuth.signIn.email({ email, password });
        const sessionResult = await neonAuth.getSession();
        return {
          data: {
            user: sessionResult.data?.user ?? result.data?.user ?? null,
            session: sessionResult.data?.session ?? null
          },
          error: sessionResult.error ?? null
        };
      } catch (error) {
        return { data: { user: null, session: null }, error };
      }
    },
    async reauthenticateWithPassword({ email, password }) {
      try {
        const result = await neonAuth.signIn.email({ email, password });
        if (result.error) return { data: null, error: result.error };
        const sessionResult = await neonAuth.getSession();
        if (sessionResult.error) return { data: null, error: sessionResult.error };
        return { data: { user: sessionResult.data?.user ?? result.data?.user ?? null }, error: null };
      } catch (error) {
        return { data: null, error };
      }
    },
    async getAccessToken() {
      try {
        const result = await neonAuth.token();
        return { data: { token: result.data?.token ?? null }, error: result.error ?? null };
      } catch (error) {
        return { data: { token: null }, error };
      }
    },
    async signInWithGoogle({ callbackURL }) {
      try {
        const result = await neonAuth.signIn.social({
          provider: "google",
          callbackURL
        });
        return { data: result.data ?? null, error: null };
      } catch (error) {
        return { data: null, error };
      }
    },
    async requestPasswordReset({ email, redirectTo }) {
      try {
        const result = await neonAuth.requestPasswordReset({ email, redirectTo });
        return { data: result.data ?? null, error: result.error ?? null };
      } catch (error) {
        return { data: null, error };
      }
    },
    async resetPassword({ newPassword, token }) {
      try {
        const result = await neonAuth.resetPassword({ newPassword, token });
        return { data: result.data ?? null, error: result.error ?? null };
      } catch (error) {
        return { data: null, error };
      }
    },
    async changePassword({ currentPassword, newPassword, revokeOtherSessions = false }) {
      try {
        const result = await neonAuth.changePassword({ currentPassword, newPassword, revokeOtherSessions });
        return { data: result.data ?? null, error: result.error ?? null };
      } catch (error) {
        return { data: null, error };
      }
    },
    async verifyOtp({ email, token, type }) {
      try {
        if (type !== "signup") throw new Error("Only signup email verification is enabled in this preview.");
        const result = await neonAuth.emailOtp.verifyEmail({ email, otp: token });
        const sessionResult = await neonAuth.getSession();
        return {
          data: {
            user: sessionResult.data?.user ?? result.data?.user ?? null,
            session: sessionResult.data?.session ?? null
          },
          error: sessionResult.error ?? null
        };
      } catch (error) {
        return { data: { user: null, session: null }, error };
      }
    },
    async signOut() {
      try {
        const result = await neonAuth.signOut();
        return { data: result.data ?? null, error: result.error ?? null };
      } catch (error) {
        return { data: null, error };
      }
    }
  };

  window.db = new Proxy(neonClient, {
    get(target, property) {
      if (property === "auth") return authFacade;
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
  window.OBSCURMATHBackend = Object.freeze({ provider: "Neon", environment: "production" });

  const placeholders = Array.from(
    document.querySelectorAll('script[type="application/x-neon-script"][data-neon-src]')
  );
  for (const placeholder of placeholders) {
    const script = document.createElement("script");
    const scriptUrl = new URL(placeholder.dataset.neonSrc, document.baseURI);
    if (scriptUrl.origin === window.location.origin) scriptUrl.searchParams.set("v", ASSET_VERSION);
    script.src = scriptUrl.href;
    script.async = false;
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = () => reject(new Error("Could not load " + script.src));
      document.head.appendChild(script);
    });
    placeholder.remove();
  }
} catch (error) {
  showStartupError(error);
}
