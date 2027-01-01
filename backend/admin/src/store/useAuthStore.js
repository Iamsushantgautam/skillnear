import { create } from 'zustand';
import api, {
    setAdminSessionRefreshedHandler,
    setAdminUnauthorizedHandler,
} from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';

const readInitialAdmin = () => {
    try {
        return JSON.parse(localStorage.getItem('adminInfo')) || null;
    } catch {
        localStorage.removeItem('adminInfo');
        return null;
    }
};

const useAuthStore = create((set, get) => ({
    user: readInitialAdmin(),
    loading: false,
    error: null,

    login: async (email, password) => {
        set({ loading: true, error: null });
        try {
            const { data } = await api.post('/api/auth/login', { email, password });

            if (data.role !== 'admin') {
                set({ error: 'Not authorized as admin', loading: false });
                return false;
            }

            localStorage.setItem('adminInfo', JSON.stringify(data));
            set({ user: data, loading: false });
            return true;
        } catch (error) {
            set({
                error: formatAdminApiError(error, 'Could not sign in. Please try again.'),
                loading: false,
            });
            return false;
        }
    },

    logout: () => {
        const current = get().user;
        if (current?.token) {
            api
                .post(
                    '/api/auth/logout',
                    {},
                    {
                        headers: { Authorization: `Bearer ${current.token}` },
                        withCredentials: true,
                    }
                )
                .catch(() => {});
        }
        localStorage.removeItem('adminInfo');
        set({ user: null });
    },
}));

setAdminSessionRefreshedHandler((nextAdmin) => {
    if (nextAdmin) {
        useAuthStore.setState({ user: nextAdmin });
    }
});

setAdminUnauthorizedHandler(() => {
    localStorage.removeItem('adminInfo');
    useAuthStore.setState({ user: null });
});

export default useAuthStore;
