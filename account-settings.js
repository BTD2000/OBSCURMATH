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
    deleteMessage.textContent =
      "The secure account-deletion service is not connected yet. No account will be deleted.";
    deleteUsernameInput.value = "";
    deleteDialog.showModal();
  });

  cancelDeleteDialog.addEventListener("click", () => deleteDialog.close());

  deleteForm.addEventListener("submit", event => {
    event.preventDefault();
    const enteredUsername = deleteUsernameInput.value.trim();
    const enteredPassword = document.getElementById("deletePasswordInput").value;

    if (!enteredPassword) {
      deleteMessage.textContent = "Enter your password.";
      return;
    }
    if (!user.username || enteredUsername !== user.username) {
      deleteMessage.textContent = "The username does not match your account.";
      return;
    }

    deleteMessage.textContent =
      "Your identity details were entered, but account deletion is not enabled yet. Your account and content have not been changed.";
  });
})();