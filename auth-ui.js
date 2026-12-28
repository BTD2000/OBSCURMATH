/* =====================================================
   FILE: auth-ui.js
   PURPOSE: Verify Neon sessions and update shared navigation.
   ===================================================== */

const AUTH_UI_PENDING_SIGNUP_KEY = "obscurmath_pending_signup";
const AUTH_UI_LEGACY_PENDING_SIGNUP_KEY = "mathworld_pending_signup";

async function loadVerifiedUser() {
  if (typeof db === "undefined") return null;

  const { data: sessionData, error: sessionError } = await db.auth.getSession();
  if (sessionError || !sessionData?.session) return null;

  const { data, error } = await db.auth.getUser();
  if (error || !data?.user) {
    await db.auth.signOut();
    return null;
  }

  const user = data.user;
  let { data: profile, error: profileError } = await db
    .from("profiles")
    .select("username, role")
    .eq("id", user.id)
    .maybeSingle();

  // A new Neon account gets its OBSCURMATH profile after email verification.
  // Keep the pending username only on this browser until profile creation succeeds.
  if (!profile && !profileError) {
    let pending = null;
    try {
      pending = JSON.parse(localStorage.getItem(AUTH_UI_PENDING_SIGNUP_KEY) || localStorage.getItem(AUTH_UI_LEGACY_PENDING_SIGNUP_KEY) || "null");
    } catch {
      pending = null;
    }

    const pendingMatchesUser =
      pending?.email?.toLowerCase() === user.email?.toLowerCase();
    // Google users choose their own public username on the login page.
    // For email sign-ups, retain the existing cross-tab recovery behavior.
    const usernameToCreate = pendingMatchesUser
      ? pending.username
      : (document.body.dataset.mode === "login" ? null : user.name);

    // The signup stores the chosen username as Neon Auth's display name too,
    // so profile creation can still finish if email verification happened
    // in another tab or on another device.
    if (/^[A-Za-z0-9_]{3,30}$/.test(usernameToCreate || "")) {
      const { error: createError } = await db.rpc("create_my_profile", {
        chosen_username: usernameToCreate
      });

      if (!createError) {
        if (pendingMatchesUser) {
          localStorage.removeItem(AUTH_UI_PENDING_SIGNUP_KEY);
          localStorage.removeItem(AUTH_UI_LEGACY_PENDING_SIGNUP_KEY);
        }
        const result = await db
          .from("profiles")
          .select("username, role")
          .eq("id", user.id)
          .maybeSingle();
        profile = result.data;
        profileError = result.error;
      } else {
        console.error("Could not create OBSCURMATH profile:", createError);
      }
    }
  }

  if (profileError || !profile) {
    console.error("OBSCURMATH profile is unavailable:", profileError);
    // Keep a newly authenticated Google user signed in on the login page
    // so auth.js can ask them to choose their public username.
    if (document.body.dataset.mode === "login" && !profileError) return null;
    await db.auth.signOut();
    return null;
  }

  user.username = profile.username;
  user.role = profile.role;
  return user;
}

// Do not cache the result: authentication can change while a page is
// open (for example, the login page first checks an anonymous session and
// then the user signs in). A cached null would incorrectly survive login.
function getVerifiedUser() {
  return loadVerifiedUser();
}

// Resolve the navigation only after the session/profile check finishes.
// Until then CSS keeps the auth controls hidden to prevent a Login flash.
(async function () {
  const root = document.documentElement;
  try {
    if (typeof db === "undefined") return;

    const loginLink = document.getElementById("loginLink");
    const signupLink = document.getElementById("signupLink");
    const accountLink = document.getElementById("accountLink");
    const logoutButton = document.getElementById("logoutButton");
    if (!loginLink || !signupLink || !accountLink || !logoutButton) return;

    const user = await getVerifiedUser();
    if (user) {
      loginLink.hidden = true;
      signupLink.hidden = true;
      accountLink.hidden = false;
      logoutButton.hidden = false;

      logoutButton.addEventListener("click", async () => {
        logoutButton.disabled = true;
        try {
          await db.auth.signOut();
        } finally {
          window.location.href = "index.html";
        }
      });
    } else {
      loginLink.hidden = false;
      signupLink.hidden = false;
      accountLink.hidden = true;
      logoutButton.hidden = true;
    }
  } catch (error) {
    console.error("Could not resolve OBSCURMATH navigation auth state:", error);
  } finally {
    root.dataset.authReady = "true";
  }
})();
