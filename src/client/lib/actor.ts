const KEY = 'vic-editor-handle';

/**
 * A random per-browser handle used only to attribute this session's edits. It is not an account
 * and carries no personal data; when real authentication arrives it can be replaced or claimed.
 */
export const getActorHandle = (): string => {
    try {
        let handle = window.localStorage.getItem(KEY);
        if (handle == null || handle.length === 0) {
            handle = crypto.randomUUID();
            window.localStorage.setItem(KEY, handle);
        }
        return handle;
    } catch {
        return 'anonymous';
    }
};
