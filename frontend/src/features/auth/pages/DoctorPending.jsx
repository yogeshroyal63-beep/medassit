import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { Heart, Clock } from "lucide-react";
import api from "../../../shared/utils/api";
import { useAuth } from "../../../shared/hooks/useAuth";
import { authService } from "../auth.service";

/**
 * Shown to doctors whose account has not been approved by an admin yet.
 * - No documents submitted yet  -> send them to the verification form.
 * - Documents submitted         -> "under review" screen with a status check.
 */
const DoctorPending = () => {
  const { user, logout, updateUser } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState("loading"); // loading | needs-docs | under-review
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get("/doctors/me")
      .then((r) => alive && setState(r.data?.licenseNumber ? "under-review" : "needs-docs"))
      .catch(() => alive && setState("needs-docs"));
    return () => { alive = false; };
  }, []);

  const checkStatus = async () => {
    setChecking(true);
    try {
      const fresh = await authService.me();
      updateUser(fresh);
      if (fresh.isApproved) {
        toast.success("Your account has been approved!");
        navigate("/doctor/dashboard", { replace: true });
      } else {
        toast("Still under review. Please check back later.");
      }
    } catch {
      toast.error("Could not check status. Try again.");
    } finally { setChecking(false); }
  };

  if (user?.isApproved !== false) return <Navigate to="/doctor/dashboard" replace />;
  if (state === "needs-docs") return <Navigate to="/doctor-verification" replace />;

  return (
    <div style={{ minHeight: "100vh", background: "var(--surface)", display: "flex", alignItems: "center", justifyContent: "center", padding: "2rem" }}>
      <div style={{ width: "100%", maxWidth: "460px", textAlign: "center" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", marginBottom: "1rem" }}>
          <Heart size={18} color="var(--brand-700)" fill="var(--brand-700)" aria-hidden="true" />
          <span style={{ fontWeight: 700 }}>MedAssist</span>
        </div>
        <div style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: "14px", padding: "2rem" }}>
          <Clock size={36} color="#b45309" aria-hidden="true" />
          <h2 style={{ margin: "0.75rem 0 0.5rem" }}>Verification pending</h2>
          <p style={{ color: "var(--text-secondary, #555)", fontSize: "14px", lineHeight: 1.6 }}>
            {state === "loading"
              ? "Checking your status…"
              : "Thanks! Your documents were submitted and are being reviewed by an admin. You'll be able to use the doctor dashboard as soon as your account is approved."}
          </p>
          <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginTop: "1.25rem", flexWrap: "wrap" }}>
            <button className="btn-primary" onClick={checkStatus} disabled={checking || state === "loading"}>
              {checking ? "Checking…" : "Check status"}
            </button>
            <button className="btn-secondary" onClick={() => navigate("/doctor-verification")}>Update documents</button>
            <button className="btn-secondary" onClick={logout}>Log out</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DoctorPending;
