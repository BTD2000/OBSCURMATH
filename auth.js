/* =====================================================
   FILE: auth.js
   PURPOSE: Handle Neon email sign-up, OTP verification, login and password recovery.
   ===================================================== */

const mode = document.body.dataset.mode;
const authForm = document.getElementById("authForm");
const message = document.getElementById("message");
const forgotPasswordButton = document.getElementById("forgotPasswordButton");
const googleSignInButton = document.getElementById("googleSignInButton");
const googleProfileSetup = document.getElementById("googleProfileSetup");
const googleProfileForm = document.getElementById("googleProfileForm");
const verificationSection = document.getElementById("verificationSection");
const verificationCode = document.getElementById("verificationCode");
const verifyEmailButton = document.getElementById("verifyEmailButton");

const PENDING_SIGNUP_KEY = "obscurmath_pending_signup";
const LEGACY_PENDING_SIGNUP_KEY = "mathworld_pending_signup";

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error", Boolean(isError));
}

function getPendingSignup() {
  try {
    return JSON.parse(localStorage.getItem(PENDING_SIGNUP_KEY) || localStorage.getItem(LEGACY_PENDING_SIGNUP_KEY) || "null");
  } catch {
    return null;
  }
}

async function createProfile(username) {
  const { error } = await db.rpc("create_my_profile", { chosen_username: username });
  if (error) {
    if (error.code === "23505") throw new Error("That username is already taken. Please choose another one.");
    throw error;
  }
}

const pageParams = new URLSearchParams(window.location.search);
if (pageParams.get("reset") === "success") {
  showMessage("Your password has been reset. You can now log in with your new password.");
} else if (pageParams.get("accountDeleted") === "1") {
  showMessage("Your account was deleted successfully. Your authored solutions and suggestions were preserved under Deleted User.");
}

if (googleSignInButton) {
  googleSignInButton.addEventListener("click", async () => {
    googleSignInButton.disabled = true;
    showMessage("Redirecting to Google...");
    try {
      const callbackURL = new URL("login.html?oauth=google", window.location.href).href;
      const { error } = await db.auth.signInWithGoogle({ callbackURL });
      if (error) throw error;
    } catch (error) {
      console.error("Google sign-in failed:", error);
      showMessage("We could not start Google sign-in. Please try again.", true);
      googleSignInButton.disabled = false;
    }
  });
}

if (googleProfileForm) {
  googleProfileForm.addEventListener("submit", async event => {
    event.preventDefault();
    const usernameInput = document.getElementById("googleUsername");
    const username = usernameInput?.value.trim() || "";
    const submitButton = googleProfileForm.querySelector("button[type='submit']");

    if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
      showMessage("Use 3 to 30 letters, numbers or underscores for your username.", true);
      usernameInput?.focus();
      return;
    }

    submitButton.disabled = true;
    try {
      const { data: userData, error: userError } = await db.auth.getUser();
      if (userError) throw userError;
      if (!userData?.user) throw new Error("Your Google session has expired. Please sign in again.");

      const usernameCheck = await db
        .from("profiles")
        .select("id")
        .eq("username", username)
        .maybeSingle();
      if (usernameCheck.error) throw usernameCheck.error;
      if (usernameCheck.data) {
        showMessage("That username is already taken. Please choose another one.", true);
        usernameInput.focus();
        return;
      }

      await createProfile(username);
      const user = await getVerifiedUser();
      if (!user) throw new Error("Your profile was created, but we could not load it. Please try again.");
      window.location.replace("index.html");
    } catch (error) {
      console.error("Google profile setup failed:", error);
      showMessage(error.message || "We could not finish setting up your profile.", true);
    } finally {
      submitButton.disabled = false;
    }
  });
}

if (forgotPasswordButton) {
  forgotPasswordButton.addEventListener("click", async () => {
    const emailInput = document.getElementById("email");
    const email = emailInput?.value.trim() || "";
    if (!email || !emailInput.checkValidity()) {
      showMessage("Enter a valid email address first.", true);
      emailInput?.focus();
      return;
    }

    forgotPasswordButton.disabled = true;
    try {
      const redirectTo = new URL("reset-password.html", window.location.href).href;
      const { error } = await db.auth.requestPasswordReset({ email, redirectTo });
      if (error) throw error;
      showMessage("If an account exists for that email, a password reset link has been sent. Check your inbox.");
    } catch (error) {
      console.error("Password reset request failed:", error);
      showMessage("We could not send a password reset email right now. Please try again later.", true);
    } finally {
      forgotPasswordButton.disabled = false;
    }
  });
}

(async function () {
  try {
    const user = await getVerifiedUser();
    if (user) {
      window.location.replace("index.html");
      return;
    }

    // A first-time Google user has a valid Neon session but no OBSCURMATH
    // profile yet. Keep the session and collect their public username.
    if (mode === "login" && googleProfileSetup) {
      const { data: userData, error: userError } = await db.auth.getUser();
      if (userError) throw userError;
      if (!userData?.user) return;

      const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("username")
        .eq("id", userData.user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (profile) {
        window.location.replace("index.html");
        return;
      }

      if (authForm) authForm.hidden = true;
      if (googleSignInButton) googleSignInButton.hidden = true;
      googleProfileSetup.hidden = false;
      showMessage("Google sign-in successful. Choose a username to finish setting up your account.");
    }
  } catch (error) {
    console.error("Session check failed:", error);
  }
})();

function getSignupErrorMessage(error) {
  const message = String(error?.message || "").toLowerCase();
  const code = String(error?.code || "").toLowerCase();

  if (
    code.includes("user_already_exists") ||
    code.includes("email_already_exists") ||
    message.includes("already exists") ||
    message.includes("already registered") ||
    message.includes("email is already") ||
    message.includes("email already") ||
    message.includes("user exists")
  ) {
    return "An account with this email already exists. Please log in or reset your password.";
  }
  if (message.includes("password") && (message.includes("weak") || message.includes("short") || message.includes("length"))) {
    return "Your password does not meet the security requirements. Use at least 8 characters.";
  }
  return "We could not create your account. Please check your details and try again.";
}

async function handleSignup(email, password) {
  const usernameInput = document.getElementById("username");
  const emailInput = document.getElementById("email");
  const username = usernameInput.value.trim();
  const confirmation = document.getElementById("confirmPassword").value;

  // Validate every field locally before making any request that could send an OTP.
  if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) {
    showMessage("Use 3 to 30 letters, numbers or underscores for your username.", true);
    usernameInput.focus();
    return;
  }
  if (!email || !emailInput.checkValidity()) {
    showMessage("Enter a valid email address.", true);
    emailInput.focus();
    return;
  }
  if (password.length < 8) {
    showMessage("Your password must contain at least 8 characters.", true);
    document.getElementById("password").focus();
    return;
  }
  if (password !== confirmation) {
    showMessage("The two passwords do not match.", true);
    document.getElementById("confirmPassword").focus();
    return;
  }

  // Check username availability first. If this check fails, stop rather than
  // sending an OTP and discovering the conflict only after verification.
  let usernameCheck;
  try {
    usernameCheck = await db
      .from("profiles")
      .select("id")
      .eq("username", username)
      .maybeSingle();
  } catch (error) {
    console.error("Username availability check failed:", error);
    showMessage("We could not check username availability. Please try again.", true);
    return;
  }

  if (usernameCheck.error) {
    console.error("Username availability check failed:", usernameCheck.error);
    showMessage("We could not check username availability. Please try again.", true);
    return;
  }
  if (usernameCheck.data) {
    showMessage("That username is already taken. Please choose another one.", true);
    usernameInput.focus();
    return;
  }

  // Neon Auth rejects an existing email during sign-up. Handle that response
  // here, before exposing the verification-code section.
  const { data, error } = await db.auth.signUp({
    email,
    password,
    options: { data: { username } }
  });
  if (error) {
    showMessage(getSignupErrorMessage(error), true);
    return;
  }
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    showMessage("An account with this email already exists. Please log in or reset your password.", true);
    return;
  }

  localStorage.setItem(PENDING_SIGNUP_KEY, JSON.stringify({ email, username }));
  if (data.session) {
    try {
      await createProfile(username);
      localStorage.removeItem(PENDING_SIGNUP_KEY);
      localStorage.removeItem(LEGACY_PENDING_SIGNUP_KEY);
      window.location.replace("index.html");
    } catch (profileError) {
      showMessage(profileError.message || "Your account was created, but its profile could not be created.", true);
    }
    return;
  }

  authForm.hidden = true;
  if (verificationSection) verificationSection.hidden = false;
  showMessage("A verification code has been sent to your email. Enter it below to finish creating your account.");
}

if (verifyEmailButton) {
  verifyEmailButton.addEventListener("click", async () => {
    const pending = getPendingSignup();
    const token = verificationCode?.value.trim();

    if (!pending?.email || !pending?.username) {
      showMessage("Signup details were not found. Please start again.", true);
      return;
    }
    if (!token) {
      showMessage("Enter the verification code from your email.", true);
      verificationCode?.focus();
      return;
    }

    verifyEmailButton.disabled = true;
    try {
      const { data: existingUserData, error: sessionCheckError } = await db.auth.getUser();
      const existingEmail = existingUserData?.user?.email?.toLowerCase();
      const pendingEmail = pending.email.toLowerCase();
      if (sessionCheckError) throw sessionCheckError;

      if (existingEmail !== pendingEmail) {
        const { error } = await db.auth.verifyOtp({ email: pending.email, token, type: "signup" });
        if (error) {
          const { data: userData, error: userError } = await db.auth.getUser();
          const signedInEmail = userData?.user?.email?.toLowerCase();
          if (userError || signedInEmail !== pendingEmail) throw error;
        }
      }

      await createProfile(pending.username);
      localStorage.removeItem(PENDING_SIGNUP_KEY);
      localStorage.removeItem(LEGACY_PENDING_SIGNUP_KEY);
      window.location.replace("index.html");
    } catch (error) {
      console.error("Email verification failed:", error);
      showMessage(error.message || "Could not verify the code. Check it and try again.", true);
    } finally {
      verifyEmailButton.disabled = false;
    }
  });
}

async function handleLogin(email, password) {
  if (!email.includes("@")) {
    showMessage("Please log in with your email address. Username login is not available in this migration preview.", true);
    return;
  }

  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) {
    showMessage(
      error.message.toLowerCase().includes("email not verified") ||
      error.message.toLowerCase().includes("email not confirmed")
        ? "Please verify your email address first."
        : "Invalid email or password.",
      true
    );
    return;
  }

  const user = await getVerifiedUser();
  if (!user) {
    showMessage("Your profile could not be loaded. Please contact the site administrator.", true);
    await db.auth.signOut();
    return;
  }
  window.location.replace("index.html");
}

authForm.addEventListener("submit", async event => {
  event.preventDefault();
  showMessage("");

  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const submitButton = authForm.querySelector("button[type='submit']");

  submitButton.disabled = true;
  try {
    if (mode === "signup") await handleSignup(email, password);
    else await handleLogin(email, password);
  } catch (error) {
    console.error("Authentication error:", error);
    showMessage(error.message || "Something went wrong. Please try again.", true);
  } finally {
    submitButton.disabled = false;
  }
});

// Signals that the page-specific auth handlers are attached.
window.OBSCURMATHAuthReady = true;
