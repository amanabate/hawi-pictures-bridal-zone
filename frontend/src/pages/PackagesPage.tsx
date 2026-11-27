import Navbar from '@/components/Navbar';
import PackagesList from '@/components/packages/PackagesList';
import Footer from '@/components/Footer';
import MobileCallBar from '@/components/MobileCallBar';
import { usePageMeta } from '@/hooks/use-page-meta';

export default function PackagesPage() {
  usePageMeta('Wedding & Bridal Packages | Hawi Pictures & Bridal Zone Ethiopia', 'Explore all 8 wedding photography and bridal salon packages plus our signature Grand Royal Supreme package. Transparent prices in Ethiopian Birr.');

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5]">
      <Navbar />
      <main className="flex-1">
        <PackagesList />
      </main>
      <Footer />
      <MobileCallBar />
    </div>
  );
}
