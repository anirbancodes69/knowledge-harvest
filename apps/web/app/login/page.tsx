import { LoginForm } from "./LoginForm";

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-sm px-6 py-24">
      <h1 className="text-2xl font-semibold tracking-tight">Knowledge Harvest</h1>
      <p className="mt-1 text-sm text-slate-600">Sign in to continue.</p>
      <LoginForm />
    </main>
  );
}
