import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '',
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('foodshare_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const message =
      err.response?.data?.error ||
      err.message ||
      'Unable to connect to FoodShare server.';
    err.userMessage = message;
    return Promise.reject(err);
  }
);

export default api;
