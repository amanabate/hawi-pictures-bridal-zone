import Navbar from '@/components/Navbar';
import BookingForm from '@/components/booking/BookingForm';
import Footer from '@/components/Footer';
import MobileCallBar from '@/components/MobileCallBar';
import { usePageMeta } from '@/hooks/use-page-meta';

export default function BookingPage() {
  usePageMeta('Book Your Wedding Date | Hawi Pictures & Bridal Zone Ethiopia', 'Online wedding date booking, package reservation, and receipt verification for Hawi Pictures & Bridal Zone Addis Ababa.');

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5]">
      <Navbar />
      <main className="flex-1">
        <BookingForm />
      </main>
      <Footer />
      <MobileCallBar />
    </div>
  );
}
