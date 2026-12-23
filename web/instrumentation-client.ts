import { reportClientError } from "@/lib/report-client";

window.addEventListener("error", (e) => void reportClientError(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => void reportClientError(e.reason));
