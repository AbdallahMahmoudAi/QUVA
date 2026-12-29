import axiosClient from "./axiosClient";

const receiptsApi = {
  getAll: () => axiosClient.get("/receipts"),
  getById: (id) => axiosClient.get(`/receipts/${id}`),
  create: (data) => axiosClient.post("/receipts", data),
  update: (id, data) => axiosClient.put(`/receipts/${id}`, data),
  delete: (id) => axiosClient.delete(`/receipts/${id}`),
};

export default receiptsApi;

