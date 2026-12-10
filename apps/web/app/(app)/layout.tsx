import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/api";
import { clearToken } from "@/lib/session";

async function logout() {
  "use server";
  await clearToken();
  redirect("/login");
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-3">
          <nav className="flex items-center gap-6 text-sm">
            <Link href="/cases" className="font-semibold">Knowledge Harvest</Link>
            <Link href="/cases" className="text-slate-600 hover:text-slate-900">Cases</Link>
            <Link href="/status" className="text-slate-600 hover:text-slate-900">Status</Link>
          </nav>
          <form action={logout} className="flex items-center gap-3 text-sm">
            <span className="text-slate-600">{user.name} <span className="text-slate-400">({user.roles.join(", ")})</span></span>
            <button className="rounded-md border border-slate-300 px-2.5 py-1 hover:bg-slate-50">Sign out</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-8">{children}</main>
    </>
  );
}
