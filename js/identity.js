// Who is using this device. A local preference, not authentication: anyone in
// the household can still see and edit everything.
const KEY = "cc-me";
let current = null;

export function getMe(people) {
  if (current && people.includes(current)) return current;
  try {
    const stored = localStorage.getItem(KEY);
    if (people.includes(stored)) current = stored;
  } catch { /* Storage blocked: the choice lasts for this session only. */ }
  return people.includes(current) ? current : null;
}

export function setMe(name) {
  current = name;
  try { localStorage.setItem(KEY, name); } catch { /* Kept in memory. */ }
}

// Resolves with the chosen name, or null when a cancelable choice is dismissed
// (Cancelar or Escape) and the current person stays.
export function askWho(people, { cancelable = false } = {}) {
  const card = document.getElementById("who-card");
  const options = card.querySelector(".who-options");
  options.replaceChildren();
  document.body.classList.add("asking-who");
  card.hidden = false;
  return new Promise((resolve) => {
    const close = (person) => {
      card.hidden = true;
      document.body.classList.remove("asking-who");
      document.removeEventListener("keydown", onKey);
      resolve(person);
    };
    const onKey = (event) => { if (event.key === "Escape") close(null); };
    const current = getMe(people);
    for (const person of people) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "who-option";
      if (person === current) button.setAttribute("aria-current", "true");
      const avatar = document.createElement("span");
      avatar.className = `avatar person-${person.toLowerCase()}`;
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = person[0];
      const name = document.createElement("span");
      name.textContent = person;
      button.append(avatar, name);
      button.addEventListener("click", () => { setMe(person); close(person); });
      options.append(button);
    }
    if (cancelable) {
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "who-cancel";
      cancel.textContent = "Cancelar";
      cancel.addEventListener("click", () => close(null));
      options.append(cancel);
      document.addEventListener("keydown", onKey);
    }
    (options.querySelector("[aria-current]") || options.querySelector("button")).focus();
  });
}
