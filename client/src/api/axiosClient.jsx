import axios from "axios";

const axiosClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  headers: {
    "Content-Type": "application/json",
  },
});

// Auto-retry safe GET requests once on transient Vercel/TiDB cold-start 5xx errors
axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error?.config;
    const status = error?.response?.status;
    const isGet = (config?.method || "").toLowerCase() === "get";
    const isTransient = !status || (status >= 500 && status <= 504);

    if (config && isGet && isTransient && !config._retried) {
      config._retried = true;
      await new Promise((resolve) => setTimeout(resolve, 400));
      return axiosClient(config);
    }
    return Promise.reject(error);
  }
);

export default axiosClient;
