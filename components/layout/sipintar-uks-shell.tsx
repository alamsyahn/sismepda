"use client"
/* SPA destinations belong to SIPINTAR's Vite runtime and require a document
   navigation. Next Link is reserved for the native /e-uks pages below. */
/* eslint-disable @next/next/no-html-link-for-pages */

import { useState } from "react"
import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { ArrowLeft, ArrowUpRight, BookOpen, HeartPulse, LayoutDashboard, Menu, ScanLine, ShieldCheck, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { sipintarWorkspaceMenu } from "@/lib/sipintar-workspace"
import { navItems } from "@/lib/nav"

export function SipintarUksShell({ children, grants, roleNames }: { children: React.ReactNode; grants: readonly string[]; roleNames: readonly string[] }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const items = sipintarWorkspaceMenu(grants)
  const active = items.find(item => item.href === pathname)
  const groups = [
    { label: "PANTAU & TINDAK LANJUTI", items: items.filter(item => !["/e-uks/pengaturan", "/e-uks/panduan", "/e-uks/dokumen"].includes(item.href)) },
    { label: "DOKUMEN & PENGELOLAAN", items: items.filter(item => ["/e-uks/pengaturan", "/e-uks/panduan", "/e-uks/dokumen"].includes(item.href)) },
  ]
  const navigation = <div className="sip-work-nav-inner">
    <a href="/" className="sip-work-brand"><Image src="/icons/logo.svg" alt="" width={40} height={40} unoptimized /><span>SIPINTAR<small>SMPN 2 Blitar</small></span></a>
    <a href="/ringkasan" className="sip-work-back"><ArrowLeft size={16} /> Ringkasan UKS</a>
    <nav aria-label="Seluruh layanan UKS">{groups.filter(group => group.items.length).map(group => <div key={group.label}><p>{group.label}</p>{group.items.map(item => {
      const Icon = navItems.find(entry => entry.href === item.href)?.icon ?? HeartPulse
      return <Link key={item.href} href={item.href} prefetch={false} aria-current={pathname === item.href ? "page" : undefined} onClick={() => setOpen(false)}><Icon size={17} /><span>{item.title}</span></Link>
    })}</div>)}</nav>
    <div className="sip-work-account"><ShieldCheck size={20} /><div><strong>{roleNames.join(" · ") || "Akun sekolah"}</strong><small>Izin diperiksa saat data dibuka</small></div></div>
    <a href="/akun" className="sip-work-back"><UserRound size={16} /> Akun saya</a>
  </div>
  return <div className="sip-workspace">
    <a className="sip-work-skip" href="#uks-main">Lewati ke konten</a>
    <aside className="sip-work-sidebar" data-sipintar-nav>{navigation}</aside>
    <Sheet open={open} onOpenChange={setOpen}><SheetContent side="left" className="w-[min(320px,90vw)] gap-0 overflow-y-auto p-0"><SheetTitle className="sr-only">Menu UKS SIPINTAR</SheetTitle>{navigation}</SheetContent></Sheet>
    <div className="sip-work-body"><header className="sip-work-header" data-sipintar-nav><div><Button variant="outline" size="icon" className="sip-work-menu-toggle" aria-label="Buka menu UKS" onClick={() => setOpen(true)}><Menu size={20} /></Button><span><small>RUANG PENGELOLAAN UKS</small><strong>{active?.title || "Layanan UKS"}</strong></span></div><a href="/kelola">Semua layanan <ArrowUpRight size={16} /></a></header>
      <main id="uks-main" className="min-w-0">{children}</main>
      <footer className="sip-work-footer">SIPINTAR · Satu data kesehatan sekolah · Tersambung langsung dengan SISMEPDA</footer>
    </div>
    <nav className="sip-work-bottom" aria-label="Navigasi SIPINTAR" data-sipintar-nav><a href="/ringkasan"><LayoutDashboard size={19} />Ringkasan</a><a href="/kelola"><BookOpen size={19} />Layanan UKS</a>{grants.includes("scan.uks.use") && grants.includes("euks.visits.create") && <a href="/scan"><ScanLine size={19} />Scan QR</a>}<a href="/akun"><UserRound size={19} />Akun</a></nav>
  </div>
}
