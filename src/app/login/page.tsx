import { passwordOnly } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default function Login() {
  return <LoginForm passwordOnly={passwordOnly()} />;
}
