// A successful worker may quote the failure message in its own report.
export function missingFinish({ status, summary }) {
  return status === "failed" && summary.startsWith("No finish result.");
}
