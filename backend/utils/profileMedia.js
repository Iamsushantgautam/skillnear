/** Use only the authenticated account, never a client-supplied path. */
export function profileUploadOptions(user) {
    const accountId = String(user?._id || '');
    if (!/^[a-f0-9]{24}$/i.test(accountId)) {
        throw new Error('Invalid authenticated account ID.');
    }
    const username = String(user?.username || '').trim();
    const safe = /^[a-zA-Z0-9_.-]{1,60}$/.test(username) && !/^\.+$/.test(username);
    const folderName = safe ? username : 'account-' + accountId;
    return {
        folder: 'skillnear/users/profile/' + folderName,
        public_id: new Date().toISOString().replace(/[:.]/g, '-'),
        resource_type: 'image',
        format: 'webp',
        quality: 'auto:good',
        transformation: [{ width: 1024, height: 1024, crop: 'limit' }],
        overwrite: false,
    };
}
