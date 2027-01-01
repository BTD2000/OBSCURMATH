/* =====================================================
   FILE: profile.js
   PURPOSE: Load and display a member's public profile.
   ===================================================== */

const profileStatus = document.getElementById("profileStatus");
const profileContent = document.getElementById("profileContent");

const profileInitial = document.getElementById("profileInitial");
const profileUsername = document.getElementById("profileUsername");
const profileJoined = document.getElementById("profileJoined");
const profileRole = document.getElementById("profileRole");

const publicSolutionCount = document.getElementById("publicSolutionCount");
const solutionsStatus = document.getElementById("solutionsStatus");
const solutionList = document.getElementById("solutionList");

// ---------- Load profile ----------
async function loadProfile() {
  const params = new URLSearchParams(window.location.search);
  const username = params.get("username");

  if (!username) {
    profileStatus.textContent = "No username was provided.";
    return;
  }

  const { data: profile, error } = await db
    .from("profiles")
    .select("id, username, created_at, role")
    .eq("username", username)
    .maybeSingle();

  if (error) {
    console.error(error);
    profileStatus.textContent = "Could not load this profile.";
    return;
  }

  if (!profile) {
    profileStatus.textContent = "User not found.";
    return;
  }

  profileStatus.textContent = "";
  profileContent.hidden = false;

  // Username
  profileUsername.textContent = profile.username;
  profileInitial.textContent =
    profile.username.charAt(0).toUpperCase();

  // Role badge
  const role = profile.role || "member";

  if (profileRole) {
    profileRole.textContent =
      role.charAt(0).toUpperCase() + role.slice(1);

    profileRole.className = `badge role-${role}`;
  }

  // Joined date
  const joinedDate = new Date(profile.created_at);

  profileJoined.textContent = "Joined " +
    joinedDate.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });

  // Public solutions
  await showPublicSolutions(profile);
}

// ---------- Start ----------
loadProfile().catch(error => {
  console.error("Profile loading error:", error);
  profileStatus.textContent = "Something went wrong. Please try again.";
});