(async function () {
  const status = document.getElementById("settingsStatus");
  const box = document.getElementById("settingsContent");
  const user = await getVerifiedUser();

  if (!user) {
    status.textContent = "Please log in to manage your settings.";
    return;
  }

  box.hidden = false;

  const usernameInput = document.getElementById("usernameInput");
  const usernameMessage = document.getElementById("usernameMessage");
  const passwordMessage = document.getElementById("passwordMessage");
  const resetButton = document.getElementById("sendPasswordResetButton");
  const deleteDialog = document.getElementById("deleteAccountDialog");
  const deleteForm = document.getElementById("deleteAccountForm");
  const deleteMessage = document.getElementById("deleteDialogMessage");

  usernameInput.value = user.username || "";
  document.getElementById("currentEmail").textContent =
    user.email || "Email address unavailable";

  document.getElementById("usernameForm").addEventListener("submit", async event => {
    event.preventDefault();
    const name = usernameInput.value.trim();
    const button = event.currentTarget.querySelector("button[type='submit']");
    usernameMessage.textContent = "";

    if (!/^[A-Za-z0-9_]{3,30}$/.test(name)) {
      usernameMessage.textContent = "Use 3–30 letters, numbers, or underscores.";
      return;
    }
    if (name === user.username) {
      usernameMessage.textContent = "Your username is already up to date.";
      return;
    }

    button.disabled = true;
    button.textContent = "Saving…";
    try {
      const { data, error } = await db.from("profiles")
        .update({ username: name })
        .eq("id", user.id)
        .select("username");
      if (error) {
        usernameMessage.textContent = error.code === "23505"
          ? "That username is already taken."
          : error.message;
      } else if (!data?.length) {
        usernameMessage.textContent = "Could not update your username.";
      } else {
        user.username = name;
        usernameMessage.textContent = "Username updated successfully.";
      }
    } catch (error) {
      console.error("Username update failed:", error);
      usernameMessage.textContent = error.message || "Something went wrong.";
    } finally {
      button.disabled = false;
      button.textContent = "Save username";
    }
  });

  resetButton.addEventListener("click", async () => {
    passwordMessage.textContent = "";
    if (!user.email) {
      passwordMessage.textContent = "Your account email address is unavailable.";
      return;
    }

    resetButton.disabled = true;
    resetButton.textContent = "Sending…";
    try {
      const redirectTo = new URL("reset-password.html", window.location.href).href;
      const { error } = await db.auth.requestPasswordReset({
        email: user.email,
        redirectTo
      });
      if (error) throw error;
      passwordMessage.textContent =
        "If password reset is available for this account, a reset link has been sent. Check your inbox.";
    } catch (error) {
      console.error("Settings password reset request failed:", error);
      passwordMessage.textContent =
        "We could not send a reset email right now. Please try again later.";
    } finally {
      resetButton.disabled = false;
      resetButton.textContent = "Send password reset email";
    }
  });

  const openDeleteDialog = document.getElementById("openDeleteAccountDialog");
  const cancelDeleteDialog = document.getElementById("cancelDeleteAccount");
  const deleteUsernameInput = document.getElementById("deleteUsernameInput");

  openDeleteDialog.addEventListener("click", () => {
    deleteForm.reset();
    deleteMessage.textContent = "Enter your current password and username to continue.";
    deleteUsernameInput.value = "";
    deleteDialog.showModal();
  });

  cancelDeleteDialog.addEventListener("click", () => deleteDialog.close());

  deleteForm.addEventListener("submit", async event => {
    event.preventDefault();
    const enteredUsername = deleteUsernameInput.value.trim();
    const passwordInput = document.getElementById("deletePasswordInput");
    const enteredPassword = passwordInput.value;
    const submitButton = deleteForm.querySelector("button[type='submit']");

    if (!enteredPassword) {
      deleteMessage.textContent = "Enter your current password.";
      return;
    }
    if (!user.username || enteredUsername !== user.username) {
      deleteMessage.textContent = "The username does not match your account.";
      return;
    }
    if (!user.email) {
      deleteMessage.textContent = "Your account email address is unavailable.";
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Verifying…";
    deleteMessage.textContent = "Confirming your password…";

    try {
      // Re-authenticate against Neon Auth. The password is sent only to the
      // authentication provider and is never sent to the deletion Function.
      const reauth = await db.auth.reauthenticateWithPassword({
        email: user.email,
        password: enteredPassword
      });
      if (reauth.error) {
        const message = String(reauth.error.message || "").toLowerCase();
        if (message.includes("credential") || message.includes("password") || message.includes("invalid")) {
          throw new Error("password_invalid");
        }
        throw new Error("reauthentication_failed");
      }

      const tokenResult = await db.auth.getAccessToken();
      if (tokenResult.error || !tokenResult.data?.token) {
        throw new Error("session_token_unavailable");
      }

      submitButton.textContent = "Deleting account…";
      deleteMessage.textContent = "Removing private solutions, preserving public solutions and suggestions, then deleting your account…";

      const response = await fetch(
        "https://br-steep-leaf-bihm5qnb-deleteaccount.compute.c-5.ap-southeast-1.aws.neon.tech/",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${tokenResult.data.token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ username: enteredUsername }),
          cache: "no-store"
        }
      );

      let result = {};
      try { result = await response.json(); } catch { /* use generic error below */ }

      if (!response.ok || result.deleted !== true) {
        const messages = {
          deletion_service_not_configured: "The deletion service still needs its server-side Neon API key configured. No account data was changed.",
          username_mismatch: "The username does not match your account.",
          password_confirmation_expired: "Password confirmation expired. Please try again.",
          deleted_user_profile_missing: "The Deleted User system profile is missing. Please contact the site administrator.",
          account_data_transfer_failed: "Your content could not be transferred. Your account has not been deleted.",
          auth_user_delete_failed: "Your content was transferred, but the authentication account could not be deleted yet. Please retry or contact the administrator."
        };
        throw new Error(messages[result.error] || "Account deletion could not be completed. Your account may still be active; please retry.");
      }

      deleteMessage.textContent =
        `Account deleted. ${result.solutionsMoved || 0} public solution(s) and ${result.suggestionsMoved || 0} suggestion(s) were preserved. Private solutions were deleted.`;
      deleteDialog.close();
      try { await db.auth.signOut(); } catch { /* account may already be removed */ }
      window.location.replace("login.html?accountDeleted=1");
    } catch (error) {
      console.error("Account deletion failed:", error.message);
      if (error.message === "password_invalid") {
        deleteMessage.textContent =
          "The password is incorrect. If this account was created with Google, use the password reset email first to set a password.";
      } else if (error.message === "reauthentication_failed") {
        deleteMessage.textContent = "We could not confirm your password. Please try again.";
      } else if (error.message === "session_token_unavailable") {
        deleteMessage.textContent = "Your secure session could not be verified. Please reload the page and try again.";
      } else {
        deleteMessage.textContent = error.message || "Account deletion failed. Please try again.";
      }
    } finally {
      passwordInput.value = "";
      submitButton.disabled = false;
      submitButton.textContent = "Confirm delete";
    }
  });
})();