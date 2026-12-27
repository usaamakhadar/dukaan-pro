'use client';

import { useState, useEffect, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Users, Mail, Phone, MapPin, PlusCircle, Trash2, Search, Pencil, Wallet, History, Printer, CreditCard, CheckCircle2, FileSpreadsheet, X, Share2, Download } from "lucide-react";
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { dataUrlToBlob, isIOSOrStandalone, shareOrDownloadBlob } from '@/lib/mobile-export';
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

import { createClient } from "@/lib/supabase/client";
import { useLanguage } from "@/lib/i18n";
import CsvImporter from "@/components/CsvImporter";

type Customer = { 
  id: string; 
  name: string; 
  email: string | null; 
  phone: string | null; 
  address: string | null; 
  wallet_balance: number;
  spent: string;
};

type DebtSaleItem = {
  quantity: number;
  unit_price: number;
  total_price: number;
  products: { name: string } | { name: string }[] | null;
};

type DebtSale = {
  id: string;
  created_at: string;
  total_amount: number;
  status: string;
  payment_method: string;
  sale_items: DebtSaleItem[];
};

type DebtPayment = {
  id: string;
  amount: number;
  payment_method: string;
  payment_date: string;
};

function getItemProductName(item: DebtSaleItem): string {
  if (!item.products) return 'Item';
  if (Array.isArray(item.products)) return item.products[0]?.name || 'Item';
  return item.products.name || 'Item';
}

function formatPaymentMethodLabel(pm: string): string {
  switch (pm) {
    case 'cash_usd': return 'Cash (USD)';
    case 'cash_slsh': return 'Cash (SLSH)';
    case 'zaad': return 'ZAAD';
    case 'edahab': return 'eDahab';
    case 'evc_plus': return 'EVC Plus';
    default: return (pm || 'Cash').replace('_', ' ').toUpperCase();
  }
}

const PrintPageStyles = () => (
  <style dangerouslySetInnerHTML={{ __html: `
    @media print {
      @page { 
        margin: 0;
        size: 80mm;
      }
      /* Collapse height of all layout containers to prevent extra pages */
      html, body, #__next, main, [data-radix-portal], .flex-1 {
        height: 0 !important;
        min-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
        background: white !important;
      }
      /* Hide Radix portals, dialog overlays, wrappers, and fixed layouts to prevent blank pages */
      [data-radix-portal],
      div[role="dialog"],
      div[data-state],
      .fixed,
      .print\\:hidden {
        display: none !important;
      }
      body * { 
        visibility: hidden !important; 
      }
      .print-target, .print-target * { 
         visibility: visible !important; 
      }
      .print-target { 
         position: absolute !important; 
         left: 0 !important; 
         top: 0 !important;
         width: 80mm !important;
         height: auto !important;
         min-height: auto !important;
         margin: 0 !important;
         padding: 8px !important;
         box-shadow: none !important; 
         border: none !important; 
         background: white !important;
         display: block !important;
      }
    }
  `}} />
);

export default function CustomersPage() {
  const { t, lang } = useLanguage();
  const supabase = createClient();

  const [isLoading, setIsLoading] = useState(true);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState("");
  const [tenantSettings, setTenantSettings] = useState<any>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const statementRef = useRef<HTMLDivElement>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formData, setFormData] = useState({ name: '', email: '', phone: '', address: '' });
  const [searchQuery, setSearchQuery] = useState("");

  // Customer Profile State
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  const [isExportingStatement, setIsExportingStatement] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const statementCardRef = useRef<HTMLDivElement>(null);
  const [customerDebtSales, setCustomerDebtSales] = useState<DebtSale[]>([]);
  const [customerPayments, setCustomerPayments] = useState<DebtPayment[]>([]);
  const [isLoadingLedger, setIsLoadingLedger] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentAmountSLSH, setPaymentAmountSLSH] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash_usd");
  const [exchangeRate, setExchangeRate] = useState(8500);

  useEffect(() => {
    fetchCustomers();
  }, []);

  const fetchCustomers = async () => {
    setIsLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    
    // Get Tenant ID
    const { data: roleData } = await supabase
      .from('user_roles')
      .select('tenant_id, tenants(name)')
      .eq('user_id', user.id)
      .single();

    if (roleData) {
      setTenantId(roleData.tenant_id);
      // @ts-ignore
      setStoreName(roleData.tenants?.name || "");

      // Fetch settings
      const { data: settings } = await supabase.from('tenant_settings').select('*').eq('tenant_id', roleData.tenant_id).single();
      if (settings) {
        setTenantSettings(settings);
        if (settings.exchange_rate) setExchangeRate(settings.exchange_rate);
      }
      
      // Fetch Customers with their Sales
      const { data: custData } = await supabase
        .from('customers')
        .select('*, sales(total_amount, status)')
        .order('created_at', { ascending: false });
        
      if (custData) {
        setCustomers(custData.map((c: any) => {
          // Aggregate total spent across completed and debt (credit) sales
          const spent = c.sales
             ?.filter((s: any) => s.status !== 'refunded' && s.status !== 'cancelled')
             ?.reduce((acc: number, curr: any) => acc + Number(curr.total_amount), 0) || 0;

          return {
            id: c.id,
            name: c.name,
            email: c.email,
            phone: c.phone,
            address: c.address,
            wallet_balance: parseFloat(c.wallet_balance || "0"),
            spent: `$${spent.toFixed(2)}`
          };
        }));
        
        // Fetch exchange rate once
        const { data: settings } = await supabase.from('tenant_settings').select('exchange_rate').eq('tenant_id', roleData.tenant_id).single();
        if (settings?.exchange_rate) setExchangeRate(settings.exchange_rate);
      }
    }
    setIsLoading(false);
  };

  const handleOpenAdd = () => {
    setIsAddOpen(true);
  };

  const filteredCustomers = customers.filter((c: Customer) => 
    c.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    (c.phone && c.phone.includes(searchQuery)) ||
    (c.email && c.email.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const handleAddSubmit = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (!tenantId) return;

    if (!formData.name) {
      toast.error(lang === 'en' ? "Customer name is required. ⚠️" : "Magaca macmiilka waa in la buuxiyaa. ⚠️");
      return;
    }

    const customerData = {
      tenant_id: tenantId,
      name: formData.name,
      email: formData.email,
      phone: formData.phone,
      address: formData.address,
    };

    const { data, error } = await supabase.from('customers').insert([customerData]).select().single();

    if (error) {
      toast.error(error.message);
      return;
    }

    if (data) {
      setCustomers((prev: any) => [{
        id: data.id,
        name: data.name,
        email: data.email,
        phone: data.phone,
        address: data.address,
        wallet_balance: 0,
        spent: "$0.00"
      }, ...prev]);
    }
    
    setIsAddOpen(false);
    toast.success(lang === 'en' ? "Customer added successfully! 👤" : "Macaamiil cusub waa lagu daray! 👤");
  };

  const handleDelete = (id: string, name: string) => {
    setDeleteTarget({ id, name });
  };

  const confirmDeleteCustomer = async () => {
    if (!deleteTarget) return;
    const { error } = await supabase.from('customers').delete().eq('id', deleteTarget.id);
    if (!error) {
      setCustomers(prev => prev.filter(c => c.id !== deleteTarget.id));
      toast.success(lang === 'en' ? "Customer deleted!" : "Macmiilka waa la tirtiray!");
      setIsProfileOpen(false);
      setDeleteTarget(null);
    } else {
      toast.error(error.message);
    }
  };

  const handleUpdate = async () => {
    if (!selectedCustomer) return;
    const { error } = await supabase.from('customers').update({
       name: selectedCustomer.name,
       email: selectedCustomer.email,
       phone: selectedCustomer.phone,
       address: selectedCustomer.address
    }).eq('id', selectedCustomer.id);

    if (error) {
       toast.error(error.message);
    } else {
       toast.success(lang === 'en' ? "Profile Updated!" : "Profile-ka waa la bedelay!");
       fetchCustomers();
    }
  };

  const handlePayDebt = async () => {
    if (!selectedCustomer) return;
    const amountUSD = parseFloat(paymentAmount);
    if (!paymentAmount || isNaN(amountUSD) || amountUSD <= 0) {
      toast.error(lang === 'en' ? "Please enter a valid payment amount." : "Fadlan gali lacagta la bixinayo marka hore.");
      return;
    }

    // 1. Update Balance
    const newBal = selectedCustomer.wallet_balance + amountUSD;
    const { error: balError } = await supabase.from('customers').update({ wallet_balance: newBal }).eq('id', selectedCustomer.id);

    if (balError) {
       toast.error(balError.message);
       return;
    }

    // 2. Log Payment Record
    await supabase.from('payments').insert([{
       tenant_id: tenantId,
       customer_id: selectedCustomer.id,
       amount: amountUSD,
       payment_method: paymentMethod,
       payment_date: new Date().toISOString()
    }]);

    toast.success(lang === 'en' ? `Payment of $${amountUSD.toFixed(2)} recorded! 💸` : `Lacag qabasho dhan $${amountUSD.toFixed(2)} waa la xereeyay! 💸`);
    setPaymentAmount("");
    setPaymentAmountSLSH("");
    setIsPaying(false);
    fetchCustomers();
    // Update modal local state and refresh ledger history
    setSelectedCustomer(prev => prev ? { ...prev, wallet_balance: newBal } : null);
    fetchCustomerLedger(selectedCustomer.id);
  };

  const fetchCustomerLedger = async (customerId: string) => {
    setIsLoadingLedger(true);
    try {
      const [salesRes, paymentsRes] = await Promise.all([
        supabase
          .from('sales')
          .select('id, created_at, total_amount, status, payment_method, sale_items(quantity, unit_price, total_price, products(name))')
          .eq('customer_id', customerId)
          .or('status.eq.debt,payment_method.eq.credit,payment_method.eq.deyn')
          .order('created_at', { ascending: false }),
        supabase
          .from('payments')
          .select('id, amount, payment_method, payment_date')
          .eq('customer_id', customerId)
          .order('payment_date', { ascending: false }),
      ]);

      setCustomerDebtSales((salesRes.data as DebtSale[]) || []);
      setCustomerPayments((paymentsRes.data as DebtPayment[]) || []);
    } catch (err) {
      console.error('Failed to fetch customer debt ledger:', err);
    } finally {
      setIsLoadingLedger(false);
    }
  };

  const handlePrintStatement = () => {
    if (selectedCustomer) {
      fetchCustomerLedger(selectedCustomer.id);
    }
    setIsStatementOpen(true);
  };

  const handleExportStatement = async (format: 'image' | 'pdf' | 'print') => {
    if (!selectedCustomer) return;

    if (format === 'print' && !isIOSOrStandalone()) {
      window.print();
      return;
    }

    const el = statementCardRef.current;
    if (!el) return;

    setIsExportingStatement(true);
    const loadingToast = toast.loading(
      lang === 'en' ? "Preparing statement..." : "Warqadda deynta waa la diyaarinayaa..."
    );

    try {
      const imgData = await toPng(el, {
        quality: 1,
        pixelRatio: 3,
        backgroundColor: '#ffffff',
        style: {
          width: '360px',
          height: 'auto',
          transform: 'none',
          margin: '0',
          position: 'relative',
        },
      });

      const safeName = selectedCustomer.name.replace(/[^a-zA-Z0-9-_]/g, '_');

      if (format === 'image') {
        const blob = await dataUrlToBlob(imgData);
        const result = await shareOrDownloadBlob(
          blob,
          `statement-${safeName}.png`,
          'image/png',
          `Balance Statement - ${selectedCustomer.name}`
        );
        toast.dismiss(loadingToast);
        if (result !== 'cancelled') {
          toast.success(lang === 'en' ? "Statement ready! ✅" : "Warqadda waa la diyaariyay! ✅");
        }
      } else {
        const tempImg = new window.Image();
        tempImg.src = imgData;
        await new Promise((resolve, reject) => {
          tempImg.onload = resolve;
          tempImg.onerror = reject;
        });
        const pdfHeight = (tempImg.height * 80) / tempImg.width;
        const pdf = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: [80, pdfHeight],
        });
        pdf.addImage(imgData, 'PNG', 0, 0, 80, pdfHeight);
        const pdfBlob = pdf.output('blob');
        const result = await shareOrDownloadBlob(
          pdfBlob,
          `statement-${safeName}.pdf`,
          'application/pdf',
          `Balance Statement - ${selectedCustomer.name}`
        );
        toast.dismiss(loadingToast);
        if (result !== 'cancelled') {
          toast.success(lang === 'en' ? "Statement PDF ready! ✅" : "Warqadda PDF waa la diyaariyay! ✅");
        }
      }
    } catch (err) {
      toast.dismiss(loadingToast);
      console.error("Statement export failed:", err);
      toast.error(
        lang === 'en'
          ? `Could not export statement: ${(err as Error)?.message || 'Unknown error'}`
          : `Khalad ayaa dhacay: ${(err as Error)?.message || 'Isku day mar kale'}`
      );
    } finally {
      setIsExportingStatement(false);
    }
  };

  const handleUSDChange = (val: string) => {
    setPaymentAmount(val);
    const num = parseFloat(val);
    if (!isNaN(num)) {
       setPaymentAmountSLSH((num * exchangeRate).toFixed(0));
    } else {
       setPaymentAmountSLSH("");
    }
  };

  const handleSLSHChange = (val: string) => {
    setPaymentAmountSLSH(val);
    const num = parseFloat(val);
    if (!isNaN(num)) {
       setPaymentAmount((num / exchangeRate).toFixed(2));
    } else {
       setPaymentAmount("");
    }
  };

  const handleOpenProfile = (c: Customer) => {
    setSelectedCustomer(c);
    setCustomerDebtSales([]);
    setCustomerPayments([]);
    setIsProfileOpen(true);
    fetchCustomerLedger(c.id);
  };

  const debtLineItems = customerDebtSales.flatMap((sale) =>
    (sale.sale_items || []).map((item, idx) => ({
      key: `${sale.id}-${idx}`,
      date: sale.created_at,
      name: getItemProductName(item),
      quantity: item.quantity,
      unitPrice: Number(item.unit_price),
      totalPrice: Number(item.total_price),
    }))
  );
  const totalDebtTaken = customerDebtSales.reduce((acc, s) => acc + Number(s.total_amount || 0), 0);
  const totalDebtPaid = customerPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0);

  return (
    <div className="space-y-6 max-w-6xl relative">
      <PrintPageStyles />
      
      {/* --- PROFESSIONAL PRINT VIEW (Statement) --- */}
      {selectedCustomer && (
        <div ref={statementRef} className="absolute top-[-9999px] left-[-9999px] print-target w-[80mm] bg-white text-black p-2 text-[9px] leading-tight font-mono flex flex-col items-center justify-start">
          <div className="w-full bg-white">
             <div className="text-center mb-1">
                <p className="text-[8px] font-bold uppercase tracking-widest">Debt Statement #{selectedCustomer.id.slice(0,6).toUpperCase()}</p>
             </div>
             <div className="flex justify-between text-[8px] mb-2 border-b border-zinc-200 pb-1">
                <span>{new Date().toLocaleDateString()}</span>
                <span>{new Date().toLocaleTimeString()}</span>
             </div>

             <div className="text-center mb-3">
                <h1 className="text-sm font-black uppercase mb-0.5">{storeName || "MY STORE"}</h1>
                {tenantSettings?.receipt_header && (
                   <p className="text-[8px] font-medium leading-tight whitespace-pre-wrap">{tenantSettings.receipt_header}</p>
                )}
                
                {(() => {
                   if (!tenantSettings?.receipt_footer) return null;
                   try {
                      const parsedFooter = JSON.parse(tenantSettings.receipt_footer);
                      const hasPhones = parsedFooter.phone1 || parsedFooter.phone2 || parsedFooter.phone3;
                      const hasPayments = parsedFooter.zaad || parsedFooter.edahab;
                      
                      return (
                         <div className="text-[8px] font-bold leading-tight font-mono space-y-0.5 mt-0.5">
                            {hasPhones && (
                               <p>
                                  Tel: {[parsedFooter.phone1, parsedFooter.phone2, parsedFooter.phone3].filter(Boolean).join(" | ")}
                               </p>
                            )}
                            {hasPayments && (
                               <p>
                                  {[
                                     parsedFooter.zaad ? `ZAAD: ${parsedFooter.zaad}` : null,
                                     parsedFooter.edahab ? `E-Dahab: ${parsedFooter.edahab}` : null
                                  ].filter(Boolean).join(" // ")}
                               </p>
                            )}
                         </div>
                      );
                   } catch (e) {
                      return null;
                   }
                })()}
             </div>

             <div className="border-t border-b border-black py-1 mb-3">
                 <h2 className="text-center text-[10px] font-black uppercase tracking-widest">Warqadda Deynta</h2>
              </div>

              <div className="space-y-1 mb-4">
                 <div className="flex justify-between items-center border-b border-zinc-100 pb-0.5">
                    <span className="font-bold uppercase text-[9px]">Macmiilka:</span>
                    <span className="font-black uppercase text-[9px]">{selectedCustomer.name}</span>
                 </div>
                 <div className="flex justify-between items-center border-b border-zinc-100 pb-0.5">
                    <span className="font-bold uppercase text-[9px]">Taleefanka:</span>
                    <span className="font-bold text-[9px]">{selectedCustomer.phone || "---"}</span>
                 </div>

                 {debtLineItems.length > 0 && (
                    <div className="mt-2 pt-1 border-t border-dashed border-black">
                       <p className="text-[8px] font-black uppercase mb-1">Alaabta Deynta (Debt Items):</p>
                       <div className="flex justify-between text-[8px] font-black border-b border-black pb-0.5 mb-1">
                          <span className="w-1/2">SHAYGA</span>
                          <span className="w-1/6 text-center">QTY</span>
                          <span className="w-1/3 text-right">QIIMAHA</span>
                       </div>
                       {debtLineItems.map((item) => (
                          <div key={item.key} className="flex justify-between items-start text-[8px] py-0.5 border-b border-zinc-100">
                             <div className="w-1/2 pr-1">
                                <p className="font-bold uppercase leading-tight">{item.name}</p>
                                <p className="text-[7px] opacity-70">{new Date(item.date).toLocaleDateString()}</p>
                             </div>
                             <span className="w-1/6 text-center">x{item.quantity}</span>
                             <span className="w-1/3 text-right font-bold">${item.totalPrice.toFixed(2)}</span>
                          </div>
                       ))}
                    </div>
                 )}

                 {customerPayments.length > 0 && (
                    <div className="mt-2 pt-1 border-t border-dashed border-black">
                       <p className="text-[8px] font-black uppercase mb-1">Lacagaha la Bixiyay (Payments):</p>
                       {customerPayments.map((p) => (
                          <div key={p.id} className="flex justify-between text-[8px] py-0.5">
                             <span>{new Date(p.payment_date).toLocaleDateString()} ({formatPaymentMethodLabel(p.payment_method)})</span>
                             <span className="font-bold">-${Number(p.amount).toFixed(2)}</span>
                          </div>
                       ))}
                    </div>
                 )}
                 
                 <div className="border-y border-black mt-2 py-1">
                    <div className="flex justify-between items-center">
                       <p className="text-[9px] font-black uppercase">Current Balance (Deyn)</p>
                       <p className="text-[12px] font-black">${Math.abs(selectedCustomer.wallet_balance).toFixed(2)}</p>
                    </div>
                    <div className="flex justify-between items-center mt-1 pt-0.5 opacity-70">
                       <p className="text-[8px] font-bold italic">Equivalent (SLSH):</p>
                       <p className="text-[9px] font-black">{(Math.abs(selectedCustomer.wallet_balance) * exchangeRate).toLocaleString()} SH</p>
                    </div>
                 </div>
              </div>

              <div className="text-center mt-3 pt-1 border-t border-dashed border-black">
                 <p className="text-[8px] italic font-bold">*** Mahadsanid / Thank You ***</p>
                 {(() => {
                    if (!tenantSettings?.receipt_footer) return null;
                    try {
                       const parsedFooter = JSON.parse(tenantSettings.receipt_footer);
                       if (parsedFooter.email) {
                          return <p className="text-[7px] font-semibold text-zinc-500 mt-0.5">Email: {parsedFooter.email}</p>;
                       }
                    } catch (e) {}
                    return null;
                 })()}
                 <p className="text-[7px] font-bold uppercase mt-1 opacity-50">Powered by Dukaan Pro</p>
              </div>
          </div>
        </div>
      )}

      {/* --- ALL UI ELEMENTS (Hidden during print) --- */}
      <div className="print:hidden space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
             <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#141b2d]">{t('customers')}</h2>
             <p className="text-sm text-zinc-500 mt-1">Manage your store's customer database.</p>
          </div>
          <div className="grid grid-cols-2 sm:flex gap-2.5 w-full md:w-auto shrink-0">
            <Button 
               onClick={() => setIsImportOpen(true)}
               disabled={isLoading || !tenantId}
               variant="outline"
               className="w-full sm:w-auto border-zinc-200 text-[#141b2d] bg-white rounded-xl shadow-sm hover:bg-zinc-50 h-11 sm:h-12 px-3 sm:px-4 text-xs sm:text-sm font-bold transition-all active:scale-95 disabled:opacity-50"
            >
              <FileSpreadsheet className="mr-1.5 sm:mr-2 h-4 w-4 sm:h-5 sm:w-5 text-emerald-600 shrink-0" />
              <span className="truncate">{lang === 'en' ? 'Import CSV' : 'QuickBooks'}</span>
            </Button>
            <Button 
               onClick={handleOpenAdd}
               disabled={isLoading || !tenantId}
               className="w-full sm:w-auto bg-[#141b2d] hover:bg-[#1f2945] text-white rounded-xl shadow-md h-11 sm:h-12 px-3 sm:px-6 text-xs sm:text-sm font-bold transition-all active:scale-95 disabled:opacity-50"
            >
               <PlusCircle className="mr-1.5 sm:mr-2 h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
               <span className="truncate">{lang === 'en' ? 'Add Customer' : 'Macmiil Cusub'}</span>
            </Button>
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-sm flex items-center space-x-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-zinc-400" />
              <Input 
                placeholder={lang === 'en' ? "Search by Name, Phone, Email..." : "Ku raadi Magac, Taleefoon, iwm..."}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 h-11 bg-[#f9f9fb] border-zinc-200 rounded-xl"
              />
            </div>
        </div>

        <div className="grid gap-4">
        {isLoading ? (
           <div className="flex flex-col items-center justify-center py-20 bg-white rounded-3xl border border-zinc-100 shadow-sm">
             <div className="h-10 w-10 border-4 border-[#141b2d] border-t-transparent rounded-full animate-spin mb-4"></div>
             <p className="text-zinc-500 font-bold tracking-tight">Loading Premium Customer Data...</p>
           </div>
         ) : filteredCustomers.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-zinc-200 text-zinc-400">
              <Users className="h-12 w-12 mx-auto mb-4 opacity-20" />
              <p className="text-lg font-medium">{lang === 'en' ? `No results for "${searchQuery}"` : `Wax natiijo ah looma helin "${searchQuery}"`}</p>
            </div>
         ) : (
          <>
          {/* MOBILE CARD VIEW (All buttons & debt info immediately visible!) */}
          <div className="md:hidden space-y-3">
            {filteredCustomers.map((c) => {
              const initials = c.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
              const colors = ['bg-blue-100 text-blue-600', 'bg-purple-100 text-purple-600', 'bg-emerald-100 text-emerald-600', 'bg-orange-100 text-orange-600', 'bg-pink-100 text-pink-600'];
              const colorClass = colors[c.name.length % colors.length];

              return (
                <div
                  key={c.id}
                  data-testid="customer-mobile-card"
                  onClick={() => handleOpenProfile(c)}
                  className="bg-white rounded-2xl border border-zinc-200/80 p-4 shadow-sm active:scale-[0.99] transition-all cursor-pointer space-y-3"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`h-11 w-11 ${colorClass} rounded-2xl flex items-center justify-center font-black text-sm shadow-xs shrink-0`}>
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <p className="font-black text-[#141b2d] uppercase text-sm tracking-tight truncate">{c.name}</p>
                        <p className="text-xs text-zinc-500 font-semibold flex items-center mt-0.5 truncate">
                          <Phone className="h-3 w-3 mr-1 text-zinc-400 shrink-0" />
                          {c.phone || 'No Phone'}
                        </p>
                      </div>
                    </div>
                    <div className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-xl border text-xs font-black ${c.wallet_balance < 0 ? 'bg-red-50 border-red-100 text-red-600' : 'bg-emerald-50 border-emerald-100 text-emerald-600'}`}>
                      {c.wallet_balance < 0 ? `-$${Math.abs(c.wallet_balance).toFixed(2)}` : `$${c.wallet_balance.toFixed(2)}`}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-zinc-100">
                    <div className="text-xs font-bold text-zinc-500">
                      {lang === 'en' ? 'Spent:' : 'Iibka:'} <span className="font-black text-[#141b2d]">{c.spent}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {c.phone && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-xl"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (c.phone) {
                              window.open(`https://wa.me/${c.phone.replace(/\s+/g, '')}`, '_blank');
                            }
                          }}
                        >
                          <Phone className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 bg-zinc-100 text-[#141b2d] hover:bg-zinc-200 rounded-xl"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCustomer(c);
                          fetchCustomerLedger(c.id);
                          setIsStatementOpen(true);
                        }}
                      >
                        <Printer className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 px-3 bg-[#f4f7fe] text-blue-600 hover:bg-blue-100 rounded-xl font-bold text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenProfile(c);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" />
                        {lang === 'en' ? 'Open' : 'Fur'}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* DESKTOP TABLE VIEW */}
          <div className="hidden md:block bg-white rounded-3xl border border-zinc-200 shadow-xl overflow-hidden overflow-x-auto min-w-full">
            <table className="w-full text-left border-collapse min-w-[800px]">
              <thead>
                <tr className="bg-[#f9f9fb] border-b border-zinc-100">
                  <th className="px-6 py-4 text-[11px] font-black text-zinc-400 uppercase tracking-widest">{lang === 'en' ? 'Customer Profile' : 'Suraadda Macmiilka'}</th>
                  <th className="px-6 py-4 text-[11px] font-black text-zinc-400 uppercase tracking-widest">{lang === 'en' ? 'Contact' : 'Xiriirka'}</th>
                  <th className="px-6 py-4 text-[11px] font-black text-zinc-400 uppercase tracking-widest">{lang === 'en' ? 'Balance / Debt' : 'Deynta'}</th>
                  <th className="px-6 py-4 text-[11px] font-black text-zinc-400 uppercase tracking-widest">{lang === 'en' ? 'Total Spent' : 'Iibka Guud'}</th>
                  <th className="px-6 py-4 text-[11px] font-black text-zinc-400 uppercase tracking-widest text-right">{lang === 'en' ? 'Actions' : 'Waxqabad'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-50">
                {filteredCustomers.map((c) => {
                  const initials = c.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
                  const colors = ['bg-blue-100 text-blue-600', 'bg-purple-100 text-purple-600', 'bg-emerald-100 text-emerald-600', 'bg-orange-100 text-orange-600', 'bg-pink-100 text-pink-600'];
                  const colorClass = colors[c.name.length % colors.length];

                  return (
                    <tr 
                      key={c.id} 
                      onClick={() => handleOpenProfile(c)}
                      className="hover:bg-zinc-50/80 transition-all cursor-pointer group"
                    >
                      <td className="px-6 py-5">
                        <div className="flex items-center space-x-4">
                          <div className={`h-11 w-11 ${colorClass} rounded-2xl flex items-center justify-center font-black text-sm shadow-sm`}>
                            {initials}
                          </div>
                          <div>
                            <p className="font-black text-[#141b2d] group-hover:text-blue-600 transition-colors uppercase text-sm tracking-tight">{c.name}</p>
                            <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-widest mt-0.5">{c.address || 'Address Not Set'}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="space-y-1">
                          <div className="flex items-center text-xs font-bold text-[#141b2d]">
                            <Phone className="h-3 w-3 mr-1.5 text-zinc-400" />
                            {c.phone || 'No Phone'}
                          </div>
                          {c.email && (
                            <div className="flex items-center text-[10px] text-zinc-400 font-medium">
                              <Mail className="h-2.5 w-2.5 mr-1.5" />
                              {c.email}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className={`inline-flex items-center px-3 py-1.5 rounded-xl border ${c.wallet_balance < 0 ? 'bg-red-50 border-red-100 text-red-600' : 'bg-emerald-50 border-emerald-100 text-emerald-600'}`}>
                          <Wallet className="h-3 w-3 mr-1.5" />
                          <span className="font-black text-sm">
                            {c.wallet_balance < 0 ? `-$${Math.abs(c.wallet_balance).toFixed(2)}` : `$${c.wallet_balance.toFixed(2)}`}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-5 font-black text-[#141b2d] text-sm">
                        {c.spent}
                      </td>
                      <td className="px-6 py-5 text-right">
                        <div className="flex items-center justify-end space-x-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all">
                          {c.phone && (
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-9 w-9 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-xl"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (c.phone) {
                                  window.open(`https://wa.me/${c.phone.replace(/\s+/g, '')}`, '_blank');
                                }
                              }}
                            >
                              <Phone className="h-4 w-4" />
                            </Button>
                          )}
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-9 w-9 bg-[#f4f7fe] text-blue-600 hover:bg-blue-100 rounded-xl"
                            onClick={(e) => {
                               e.stopPropagation();
                               handleOpenProfile(c);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
         )}
        </div>
      </div>

      {/* --- CUSTOMER PROFILE & PAYMENT DIALOG --- */}
      <Dialog open={isProfileOpen} onOpenChange={setIsProfileOpen}>
         <DialogContent showCloseButton={false} className="w-[calc(100%-1.5rem)] sm:max-w-[550px] md:max-w-[600px] rounded-3xl bg-white border-zinc-200 p-0 gap-0 shadow-2xl custom-scrollbar">
            {selectedCustomer && (
              <>
                {/* Header Section */}
                <div className="bg-[#141b2d] p-4 sm:p-7 text-white print:hidden rounded-t-3xl">
                   <div className="flex justify-between items-start gap-2 mb-4 sm:mb-6">
                      <div className="flex items-center space-x-3 sm:space-x-4 min-w-0">
                         <div className="h-12 w-12 sm:h-16 sm:w-16 bg-white/10 rounded-2xl sm:rounded-3xl flex items-center justify-center text-white backdrop-blur-sm border border-white/10 shrink-0">
                            <Users className="h-6 w-6 sm:h-8 sm:w-8" />
                         </div>
                         <div className="min-w-0">
                            <h2 className="text-xl sm:text-2xl font-black truncate">{selectedCustomer.name}</h2>
                            <p className="text-zinc-400 font-bold uppercase text-[9px] sm:text-[10px] tracking-widest mt-0.5">Customer Profile / Suraadda Macmiilka</p>
                         </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                        <Button variant="ghost" size="icon" onClick={handlePrintStatement} className="text-white hover:bg-white/15 bg-white/10 h-10 w-10 rounded-xl">
                           <Printer className="h-4 w-4 sm:h-5 sm:w-5"/>
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setIsProfileOpen(false)} className="text-white hover:bg-white/15 bg-white/10 h-10 w-10 rounded-xl">
                           <X className="h-4 w-4 sm:h-5 sm:w-5"/>
                        </Button>
                      </div>
                   </div>
 
                   <div className="grid grid-cols-2 gap-3 sm:gap-4">
                      <div className="bg-white/10 rounded-2xl p-3 sm:p-4 backdrop-blur-sm pointer-events-none">
                         <p className="text-[9px] sm:text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Balance / Haraaga</p>
                         <p className={`text-xl sm:text-2xl font-black ${selectedCustomer.wallet_balance < 0 ? 'text-red-400' : 'text-green-400'}`}>
                            ${selectedCustomer.wallet_balance.toFixed(2)}
                         </p>
                      </div>
                      <div className="bg-white/10 rounded-2xl p-3 sm:p-4 backdrop-blur-sm">
                         <p className="text-[9px] sm:text-[10px] font-bold text-zinc-400 uppercase tracking-widest mb-1">Total Spent / Iibka</p>
                         <p className="text-xl sm:text-2xl font-black">{selectedCustomer.spent}</p>
                      </div>
                   </div>
                </div>
 
                {/* Edit & Payment Section */}
                <div className="p-5 sm:p-8 space-y-4 sm:space-y-6 print:hidden">
                   {/* Fields */}
                   <div className="grid gap-4">
                      <div className="grid gap-1.5">
                         <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest px-1">Magaca Macmiilka</label>
                         <Input 
                            value={selectedCustomer.name} 
                            onChange={(e) => setSelectedCustomer({...selectedCustomer, name: e.target.value})}
                            className="bg-[#f9f9fb] h-12 border-zinc-200 text-[#141b2d] font-bold rounded-xl"
                         />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="grid gap-1.5">
                           <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest px-1">Taleefanka</label>
                           <Input 
                              value={selectedCustomer.phone || ""} 
                              onChange={(e) => setSelectedCustomer({...selectedCustomer, phone: e.target.value})}
                              className="bg-[#f9f9fb] h-12 border-zinc-200 text-[#141b2d] font-bold rounded-xl"
                           />
                        </div>
                        <div className="grid gap-1.5">
                           <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest px-1">Adress-ka</label>
                           <Input 
                              value={selectedCustomer.address || ""} 
                              onChange={(e) => setSelectedCustomer({...selectedCustomer, address: e.target.value})}
                              className="bg-[#f9f9fb] h-12 border-zinc-200 text-[#141b2d] font-bold rounded-xl"
                           />
                        </div>
                      </div>
                   </div>

                   {/* Debt Items History inside Profile */}
                   {(isLoadingLedger || debtLineItems.length > 0 || customerPayments.length > 0) && (
                      <div className="bg-[#f9f9fb] border border-zinc-200/80 rounded-2xl p-4 space-y-2.5">
                         <div className="flex items-center justify-between">
                            <h4 className="text-[#141b2d] font-black text-xs uppercase tracking-wider flex items-center gap-1.5">
                               <History className="h-3.5 w-3.5 text-blue-600" />
                               {lang === 'en' ? 'Items Taken on Debt' : 'Alaabta Deynta lagu Qaatay'}
                            </h4>
                            <span className="text-[10px] font-extrabold text-zinc-400">
                               {debtLineItems.length} {lang === 'en' ? 'items' : 'shay'}
                            </span>
                         </div>
                         {isLoadingLedger ? (
                            <p className="text-xs text-zinc-400 font-medium py-2">
                               {lang === 'en' ? 'Loading debt items...' : 'Soo dejinaya alaabta deynta...'}
                            </p>
                         ) : debtLineItems.length === 0 ? (
                            <p className="text-xs text-zinc-400 font-medium">
                               {lang === 'en' ? 'No itemized debt sales recorded.' : 'Alaab deyn ah oo diiwaangashan lama helin.'}
                            </p>
                         ) : (
                            <div className="max-h-40 overflow-y-auto divide-y divide-zinc-200/60 pr-1 custom-scrollbar">
                               {debtLineItems.map((item) => (
                                  <div key={item.key} className="py-2 flex items-center justify-between gap-2 text-xs">
                                     <div className="min-w-0">
                                        <p className="font-bold text-[#141b2d] truncate">{item.name}</p>
                                        <p className="text-[10px] text-zinc-400 font-medium">
                                           {new Date(item.date).toLocaleDateString()} · {item.quantity} × ${item.unitPrice.toFixed(2)}
                                        </p>
                                     </div>
                                     <span className="font-black text-red-600 shrink-0">${item.totalPrice.toFixed(2)}</span>
                                  </div>
                               ))}
                            </div>
                         )}
                      </div>
                   )}

                   {/* Payment Section */}
                   {selectedCustomer.wallet_balance < 0 && (
                      <div className="bg-red-50 border border-red-100 rounded-3xl p-6">
                        <h4 className="text-red-700 font-black text-sm uppercase mb-4 flex items-center">
                           <CreditCard className="h-4 w-4 mr-2"/> Lacag Qabasho (Receive Debt Payment)
                        </h4>
                        <div className="flex flex-col gap-3">
                           <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1">
                                 <label className="text-[10px] font-bold text-red-400 uppercase ml-2">USD Amount ($)</label>
                                 <Input 
                                    type="number" 
                                    placeholder="0.00" 
                                    value={paymentAmount}
                                    onChange={(e) => handleUSDChange(e.target.value)}
                                    className="bg-white border-red-200 h-12 rounded-xl text-[#141b2d] font-bold"
                                 />
                              </div>
                              <div className="space-y-1">
                                 <label className="text-[10px] font-bold text-red-400 uppercase ml-2">SLSH Amount (Sh)</label>
                                 <Input 
                                    type="number" 
                                    placeholder="0" 
                                    value={paymentAmountSLSH}
                                    onChange={(e) => handleSLSHChange(e.target.value)}
                                    className="bg-white border-red-200 h-12 rounded-xl text-red-700 font-black"
                                 />
                              </div>
                           </div>
                           
                           <div className="flex gap-2 sm:gap-3">
                              <select 
                                 value={paymentMethod}
                                 onChange={(e) => setPaymentMethod(e.target.value)}
                                 className="flex-1 min-w-0 bg-white border border-red-200 h-12 rounded-xl text-[#141b2d] font-bold px-3 text-sm"
                              >
                                 <option value="cash_usd">Cash (USD)</option>
                                 <option value="cash_slsh">Cash (SLSH)</option>
                                 <option value="zaad">ZAAD</option>
                                 <option value="edahab">eDahab</option>
                              </select>
                              <Button onClick={handlePayDebt} className="bg-red-600 hover:bg-red-700 text-white font-bold h-12 px-5 sm:px-8 rounded-xl shadow-lg shadow-red-200 active:scale-95 transition-all shrink-0">
                                 Pay / Bixi
                              </Button>
                           </div>
                        </div>
                      </div>
                   )}

                   <div className="grid grid-cols-3 gap-3">
                      <Button onClick={handleUpdate} className="col-span-2 h-14 bg-[#141b2d] hover:bg-black text-white font-black rounded-2xl shadow-xl active:scale-95 transition-all">
                         Save Changes / Bedel
                      </Button>
                      <Button variant="outline" onClick={() => setIsProfileOpen(false)} className="h-14 border-zinc-200 text-zinc-500 font-bold rounded-2xl hover:bg-zinc-50 transition-all">
                         Close
                      </Button>
                   </div>
                   <div className="pt-4 mt-2 border-t border-red-100 border-dashed">
                      <Button 
                         type="button"
                         variant="ghost" 
                         onClick={() => handleDelete(selectedCustomer.id, selectedCustomer.name)} 
                         className="w-full text-red-500 hover:text-red-700 hover:bg-red-50 font-bold h-12 rounded-xl"
                      >
                         <Trash2 className="h-4 w-4 mr-2" /> Xir / Delete Profile
                      </Button>
                   </div>
                </div>
              </>
            )}
         </DialogContent>
      </Dialog>

      {/* --- BALANCE STATEMENT PREVIEW & EXPORT MODAL (Works on iOS PWA + Desktop) --- */}
      <Dialog open={isStatementOpen} onOpenChange={setIsStatementOpen}>
        <DialogContent className="w-[calc(100%-1.5rem)] sm:max-w-[420px] rounded-3xl bg-white border-zinc-200 p-4 sm:p-6 shadow-2xl">
          <DialogHeader className="mb-2">
            <DialogTitle className="text-lg sm:text-xl font-black text-[#141b2d] flex items-center gap-2">
              <Printer className="h-5 w-5 text-blue-600" />
              {lang === 'en' ? 'Balance Statement' : 'Warqadda Deynta / Statement'}
            </DialogTitle>
          </DialogHeader>

          {selectedCustomer && (
            <div className="space-y-4">
              {/* Printable & Exportable Card */}
              <div
                ref={statementCardRef}
                className="bg-white border border-zinc-200 rounded-2xl p-5 font-mono text-xs text-[#141b2d] shadow-xs"
              >
                <div className="text-center border-b border-dashed border-zinc-300 pb-3 mb-3">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                    Debt Statement #{selectedCustomer.id.slice(0, 6).toUpperCase()}
                  </p>
                  <h3 className="text-base font-black uppercase mt-1">{storeName || "DUKAAN PRO"}</h3>
                  {tenantSettings?.receipt_header && (
                    <p className="text-[10px] text-zinc-600 mt-0.5 whitespace-pre-wrap">
                      {tenantSettings.receipt_header}
                    </p>
                  )}
                  {(() => {
                    if (!tenantSettings?.receipt_footer) return null;
                    try {
                      const parsed = JSON.parse(tenantSettings.receipt_footer);
                      const phones = [parsed.phone1, parsed.phone2, parsed.phone3].filter(Boolean).join(" | ");
                      const payments = [
                        parsed.zaad ? `ZAAD: ${parsed.zaad}` : null,
                        parsed.edahab ? `eDahab: ${parsed.edahab}` : null,
                      ]
                        .filter(Boolean)
                        .join(" // ");
                      return (
                        <div className="text-[10px] font-bold text-zinc-700 mt-1 space-y-0.5">
                          {phones && <p>Tel: {phones}</p>}
                          {payments && <p>{payments}</p>}
                        </div>
                      );
                    } catch {
                      return null;
                    }
                  })()}
                </div>

                <div className="flex justify-between text-[10px] text-zinc-500 mb-3">
                  <span>{new Date().toLocaleDateString()}</span>
                  <span>{new Date().toLocaleTimeString()}</span>
                </div>

                <div className="space-y-1.5 mb-3">
                  <div className="flex justify-between">
                    <span className="font-bold uppercase text-zinc-500">Macmiilka:</span>
                    <span className="font-black uppercase">{selectedCustomer.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold uppercase text-zinc-500">Taleefanka:</span>
                    <span className="font-bold">{selectedCustomer.phone || "---"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold uppercase text-zinc-500">Iibka Guud:</span>
                    <span className="font-bold">{selectedCustomer.spent}</span>
                  </div>
                </div>

                {/* Itemized Debt Purchases */}
                <div className="border-t border-dashed border-zinc-300 pt-2.5 mb-3">
                  <p className="text-[10px] font-black uppercase tracking-wider text-[#141b2d] mb-2">
                    {lang === 'en' ? 'Items Taken on Debt' : 'Alaabta Deynta lagu Qaatay'}
                  </p>
                  {isLoadingLedger ? (
                    <p className="text-[10px] text-zinc-400 py-1">Loading items...</p>
                  ) : debtLineItems.length === 0 ? (
                    <p className="text-[10px] text-zinc-400 italic">
                      {lang === 'en' ? 'Opening / Manual Balance (No itemized sales)' : 'Deyn hore (Alaab gaar ah kuma xidhna)'}
                    </p>
                  ) : (
                    <div>
                      <div className="flex justify-between border-y border-zinc-300 py-1 text-[10px] font-black uppercase text-zinc-600 mb-1">
                        <span className="w-[54%]">Shayga</span>
                        <span className="w-[18%] text-center">Qty</span>
                        <span className="w-[28%] text-right">Qiimaha</span>
                      </div>
                      <div className="space-y-1.5">
                        {debtLineItems.map((item) => (
                          <div key={item.key} className="flex justify-between items-start text-[11px] leading-tight">
                            <div className="w-[54%] pr-1">
                              <p className="font-bold uppercase text-[#141b2d] break-words">{item.name}</p>
                              <p className="text-[9px] text-zinc-400">
                                {new Date(item.date).toLocaleDateString()} · ${item.unitPrice.toFixed(2)}
                              </p>
                            </div>
                            <span className="w-[18%] text-center font-bold">x{item.quantity}</span>
                            <span className="w-[28%] text-right font-black">${item.totalPrice.toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Debt Payments Received (if any) */}
                {customerPayments.length > 0 && (
                  <div className="border-t border-dashed border-zinc-300 pt-2.5 mb-3">
                    <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700 mb-1.5">
                      {lang === 'en' ? 'Payments Received' : 'Lacagaha la Bixiyay'}
                    </p>
                    <div className="space-y-1">
                      {customerPayments.map((p) => (
                        <div key={p.id} className="flex justify-between text-[10px]">
                          <span className="text-zinc-600">
                            {new Date(p.payment_date).toLocaleDateString()} ({formatPaymentMethodLabel(p.payment_method)})
                          </span>
                          <span className="font-black text-emerald-600">-${Number(p.amount).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-y-2 border-[#141b2d] py-2.5 my-3 space-y-1">
                  {totalDebtTaken > 0 && (
                    <div className="flex justify-between text-[10px] text-zinc-600">
                      <span className="font-bold uppercase">{lang === 'en' ? 'Total Debt Taken:' : 'Wadarta Deynta:'}</span>
                      <span className="font-bold">${totalDebtTaken.toFixed(2)}</span>
                    </div>
                  )}
                  {totalDebtPaid > 0 && (
                    <div className="flex justify-between text-[10px] text-emerald-700">
                      <span className="font-bold uppercase">{lang === 'en' ? 'Total Paid:' : 'Wadarta la Bixiyay:'}</span>
                      <span className="font-bold">-${totalDebtPaid.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center pt-1">
                    <span className="font-black uppercase text-[11px]">
                      {selectedCustomer.wallet_balance < 0 ? 'Balance / Deyn:' : 'Balance / Haraaga:'}
                    </span>
                    <span
                      className={`text-base font-black ${
                        selectedCustomer.wallet_balance < 0 ? 'text-red-600' : 'text-emerald-600'
                      }`}
                    >
                      {selectedCustomer.wallet_balance < 0
                        ? `-$${Math.abs(selectedCustomer.wallet_balance).toFixed(2)}`
                        : `$${selectedCustomer.wallet_balance.toFixed(2)}`}
                    </span>
                  </div>
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>SLSH (Rate: {exchangeRate.toLocaleString()}):</span>
                    <span className="font-bold">
                      {(Math.abs(selectedCustomer.wallet_balance) * exchangeRate).toLocaleString()} SH
                    </span>
                  </div>
                </div>

                <p className="text-center text-[10px] italic font-bold text-zinc-500 pt-1">
                  *** Mahadsanid / Thank You ***
                </p>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  disabled={isExportingStatement}
                  onClick={() => handleExportStatement('image')}
                  className="bg-[#141b2d] hover:bg-black text-white rounded-xl h-12 font-bold text-xs"
                >
                  <Share2 className="h-4 w-4 mr-1.5" />
                  {lang === 'en' ? 'Share / Image' : 'Dir / Sawir'}
                </Button>
                <Button
                  type="button"
                  disabled={isExportingStatement}
                  onClick={() => handleExportStatement('pdf')}
                  className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl h-12 font-bold text-xs"
                >
                  <Download className="h-4 w-4 mr-1.5" />
                  {lang === 'en' ? 'Save / PDF' : 'PDF / Daabac'}
                </Button>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={isExportingStatement}
                onClick={() => handleExportStatement('print')}
                className="w-full rounded-xl h-11 font-bold text-xs border-zinc-200 text-[#141b2d]"
              >
                <Printer className="h-4 w-4 mr-2" />
                {lang === 'en' ? 'Print Statement (AirPrint / Thermal)' : 'Daabac Warqadda (Print)'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* --- DELETE CUSTOMER CONFIRMATION DIALOG (iOS PWA Safe) --- */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-[380px] rounded-3xl bg-white border-zinc-200 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-black text-red-600">
              {lang === 'en' ? 'Delete Customer?' : 'Ma tirtiraysaa Macmiilkan?'}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-zinc-600 font-medium">
            {lang === 'en'
              ? `Are you sure you want to permanently delete "${deleteTarget?.name}"?`
              : `Ma hubtaa inaad si joogto ah u tirtirto macmiilka "${deleteTarget?.name}"?`}
          </p>
          <div className="grid grid-cols-2 gap-3 mt-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)} className="rounded-xl h-11 font-bold">
              {lang === 'en' ? 'Cancel' : 'Maya'}
            </Button>
            <Button type="button" onClick={confirmDeleteCustomer} className="bg-red-600 hover:bg-red-700 text-white rounded-xl h-11 font-bold">
              {lang === 'en' ? 'Delete' : 'Haa, Tirtir'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* --- ADD CUSTOMER DIALOG --- */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-[425px] rounded-2xl bg-white border-zinc-200">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold text-[#141b2d]">New Customer</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <label className="text-sm font-bold text-zinc-600">Full Name *</label>
              <Input 
                 placeholder="John Doe"
                 className="bg-[#f9f9fb] h-11 border-zinc-200 text-[#141b2d]"
                 value={formData.name}
                 onChange={(e) => setFormData({...formData, name: e.target.value})}
              />
            </div>
            <div className="grid gap-2">
              <label className="text-sm font-bold text-zinc-600">Phone Number</label>
              <Input 
                 placeholder="+252 61..."
                 className="bg-[#f9f9fb] h-11 border-zinc-200 text-[#141b2d]"
                 value={formData.phone}
                 onChange={(e) => setFormData({...formData, phone: e.target.value})}
              />
            </div>
            <div className="grid gap-2">
              <label className="text-sm font-bold text-zinc-600">Email Address (Optional)</label>
              <Input 
                 type="email"
                 placeholder="customer@example.com"
                 className="bg-[#f9f9fb] h-11 border-zinc-200 text-[#141b2d]"
                 value={formData.email}
                 onChange={(e) => setFormData({...formData, email: e.target.value})}
              />
            </div>
            <div className="grid gap-2">
              <label className="text-sm font-bold text-zinc-600">Address / City</label>
              <Input 
                 placeholder="Mogadishu, Somalia"
                 className="bg-[#f9f9fb] h-11 border-zinc-200 text-[#141b2d]"
                 value={formData.address}
                 onChange={(e) => setFormData({...formData, address: e.target.value})}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setIsAddOpen(false)} className="rounded-xl h-11">Cancel</Button>
            <Button type="button" onClick={handleAddSubmit} className="bg-[#141b2d] hover:bg-[#1f2945] text-white rounded-xl h-11 px-6">Save Customer</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CsvImporter 
         type="customers"
         tenantId={tenantId || ''}
         isOpen={isImportOpen}
         onClose={() => setIsImportOpen(false)}
         onComplete={fetchCustomers}
         lang={lang}
      />
    </div>
  );
}
