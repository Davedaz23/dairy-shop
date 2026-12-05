import { ArrowRight, Clock, Milk, ShieldCheck, Sparkles, Store, Truck } from "lucide-react";
import Link from "next/link";
import { gallerySrc, heroSrc } from "@/lib/gallery";

const highlights = [
  { Icon: Clock, title: "Fresh daily", hint: "From the farm" },
  { Icon: Truck, title: "Door delivery", hint: "To your apartment" },
  { Icon: ShieldCheck, title: "Easy pay", hint: "Cash or Telebirr" },
];

export default function Home() {
  return (
    <main className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col overflow-hidden px-5 pt-6 pb-10">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-20 size-64 rounded-full bg-leaf/15 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute top-40 -left-24 size-56 rounded-full bg-butter/25 blur-3xl"
      />

      <header className="relative flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-2xl bg-leaf text-white shadow-lg shadow-leaf/30">
            <Milk className="size-5" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-bold leading-tight">Dairy Shop</p>
            <p className="text-[11px] text-ink/55">የወተት ሱቅ · farm-fresh</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-leaf shadow-sm ring-1 ring-leaf/10">
          <Sparkles className="size-3" aria-hidden />
          AI powered
        </span>
      </header>

      <section className="relative mt-5 overflow-hidden rounded-3xl shadow-xl shadow-leaf/20">
        <img
          src={heroSrc[0]}
          alt="Fresh dairy products"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/45 to-black/10" />
        <div className="relative flex min-h-[340px] flex-col justify-end p-5 text-white">
          <span className="mb-2 inline-flex w-fit items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium ring-1 ring-white/25 backdrop-blur-sm">
            <Sparkles className="size-3" aria-hidden />
            Smart ordering
          </span>
          <h1 className="text-2xl font-extrabold leading-tight text-balance">
            Fresh dairy, delivered to your door.
          </h1>
          <p className="mt-1.5 max-w-xs text-xs text-white/85">
            Order milk, yogurt and cheese in seconds. Our assistant picks the best items for you.
          </p>
          <Link
            href="/shop/"
            className="mt-4 inline-flex w-fit items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-leaf shadow-lg transition active:scale-95"
          >
            Open shop
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </section>

      <section className="relative mt-4 grid grid-cols-3 gap-2.5">
        {highlights.map(({ Icon, title, hint }) => (
          <div
            key={title}
            className="animate-fade-up flex flex-col items-center gap-1 rounded-2xl bg-white p-3 text-center shadow-xs ring-1 ring-black/5"
          >
            <span className="grid size-8 place-items-center rounded-full bg-leaf/10 text-leaf">
              <Icon className="size-4" aria-hidden />
            </span>
            <p className="text-[11px] font-semibold leading-tight">{title}</p>
            <p className="text-[10px] text-ink/50">{hint}</p>
          </div>
        ))}
      </section>

      <section className="relative mt-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">Why you&apos;ll love it</h2>
          <span className="text-[11px] text-ink/50">Real photos from our shop</span>
        </div>
        <div className="no-scrollbar mt-2 flex gap-2.5 overflow-x-auto pb-1">
          {gallerySrc.slice(1, 5).map((src, index) => (
            <figure
              key={src}
              className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl shadow-sm"
            >
              <img
                src={src}
                alt={`Dairy shop highlight ${index + 1}`}
                className="h-full w-full object-cover"
                loading="lazy"
              />
              <div className="absolute inset-0 bg-linear-to-t from-black/55 to-transparent" />
            </figure>
          ))}
        </div>
      </section>

      <section className="relative mt-5 rounded-2xl border border-leaf/15 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-butter/25 text-ink">
            <Store className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Shop staff?</p>
            <p className="text-[11px] text-ink/55">Manage orders, stock and deliveries.</p>
          </div>
          <Link
            href="/admin/"
            className="inline-flex items-center gap-1 rounded-full border border-leaf px-3 py-1.5 text-xs font-semibold text-leaf transition active:scale-95"
          >
            Dashboard
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      </section>

      <p className="relative mt-6 text-center text-[11px] leading-relaxed text-ink/45">
        Best experienced inside Telegram · በቴሌግራም ውስጥ ይጠቀሙ
      </p>
    </main>
  );
}
