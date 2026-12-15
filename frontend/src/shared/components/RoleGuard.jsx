import { Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import Loader from "./Loader";

const RoleGuard = ({ children, role }) => {
  const { user, loading } = useAuth();

  // Wait for auth state to hydrate before making a role decision
  if (loading) {
    return <Loader label="Checking permissions…" />;
  }

  if (!user || user.role !== role) {
    return <Navigate to="/access-denied" replace />;
  }

  // Doctors must be approved by an admin before they can use the doctor area
  if (role === "doctor" && user.isApproved === false) {
    return <Navigate to="/doctor/pending" replace />;
  }

  return children;
};

export default RoleGuard;
