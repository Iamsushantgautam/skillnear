// Group old uploads by exact database reference, and new uploads by their stored folder.
export function annotateProfileOwners(resources, users = [], applications = []) {
  const byId = new Map(users.map(u => [String(u._id), u]));
  const refs = new Map();
  function add(url, owner) {
    if (!url || !owner) return;
    if (!refs.has(url)) refs.set(url, new Set());
    refs.get(url).add(owner);
  }
  const label = u => String(u?.username || (u?._id ? 'account-' + u._id : '')).trim();
  for (const u of users) {
    add(u.avatar, label(u)); add(u.profileImage, label(u));
  }
  for (const app of applications) {
    add(app.personalDetails?.profileImage, label(byId.get(String(app.userId))));
  }
  return resources.map(item => {
    const owners = new Set(refs.get(item.secure_url || item.url) || []);
    const parts = String(item.folder || '').split('/');
    if (parts[0] === 'skillnear' && parts[1] === 'users' && parts[2] === 'profile' && parts[3]) owners.add(parts[3]);
    return { ...item, profileOwners: Array.from(owners).sort() };
  });
}
