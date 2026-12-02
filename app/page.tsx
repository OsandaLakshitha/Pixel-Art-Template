import AsciiPortrait from "@/components/AsciiPortrait";

// Replace public/portrait.png (transparent cutout) to change the subject.
export default function Home() {
  return (
    <main className="fixed inset-0 bg-black">
      <AsciiPortrait src="/portrait.png" bottomInset={96} />
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 flex h-24 flex-col items-center justify-center gap-1 px-6 text-center">
        <p className="caption caption-1 font-serif text-[15px] italic text-white/70 sm:text-lg">
          Above caption eka,
        </p>
        <p className="caption caption-2 font-serif text-[13px] italic text-white/40 sm:text-base">
          Under caption eka.
        </p>
      </footer>
    </main>
  );
}