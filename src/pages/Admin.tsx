import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { hasSupabaseKeys } from '../lib/env';
import { mapProductRecord } from '../lib/products';
import { mapOrderRecord } from '../lib/orders';
import type { Order } from '../lib/orders';
import { compressImage, optimizedImageUrl, dominantColorOf } from '../lib/images';
import { Header } from '../components/Header';
import { BottomNavBar } from '../components/BottomNavBar';
import { ShareArtSheet } from '../components/ShareArtSheet';
import { InstagramSection } from '../components/InstagramSection';
import { BatchStoryPublisher } from '../components/BatchStoryPublisher';
import { BatchShareSheet } from '../components/BatchShareSheet';
import { DraftQueue } from '../components/DraftQueue';
import { PromoPostBuilder } from '../components/PromoPostBuilder';
import type { DraftCompletion } from '../components/DraftQueue';
import { fetchInstagramStatus } from '../lib/instagram';
import type { InstagramStatus } from '../lib/instagram';
import type { Product } from '../data/mockData';
import { CATEGORIES } from '../data/mockData';
import { Trash2, Edit2, UploadCloud, Plus, Minus, LogOut, PackageSearch, Share2, Square, SquareCheck, Send, Images } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/authContextValue';
import { PriceTag } from '../components/PriceTag';
import { displayPriceOf, hasDiscount } from '../lib/pricing';

interface ProductFormData {
  name: string;
  category: string;
  price: string;
  discountPercent: string;
  imageUrl: string;
  dominantColor: string;
  collectionId: string;
  features: string;
  stock: string;
  isBundle: boolean;
}

interface BundledItemFormData {
  id: string;
  name: string;
  price: string;
}

interface ProductPayload {
  name: string;
  category: string;
  price: string;
  discountPercent: number | null;
  imageUrl: string;
  dominantColor: string;
  collectionId: string;
  features: string[];
  stock: number | null;
  isBundle: boolean;
  bundledProducts: NonNullable<Product['bundledProducts']>;
}

interface StatusMessage {
  text: string;
  kind: 'success' | 'error';
}

const EMPTY_FORM: ProductFormData = {
  name: '',
  category: 'rings',
  price: 'R$ ',
  discountPercent: '',
  imageUrl: '',
  dominantColor: '',
  collectionId: '',
  features: '',
  stock: '',
  isBundle: false
};

const INPUT_CLASS = 'w-full bg-surface border hairline px-4 py-3 text-base focus:border-primary focus:outline-none transition-colors';
const LABEL_CLASS = 'block font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant mb-2';

const categoryLabelOf = (id: string): string => CATEGORIES.find(c => c.id === id)?.label ?? id;

// Painel dividido em abas (usado pelo celular): a aba fica na URL (?aba=) para o voltar funcionar.
type AdminTab = 'catalogo' | 'nova' | 'completar' | 'divulgar' | 'pedidos' | 'loja';
const ADMIN_TABS: { id: AdminTab; label: string }[] = [
  { id: 'catalogo', label: 'Catálogo' },
  { id: 'nova', label: 'Nova peça' },
  { id: 'completar', label: 'A completar' },
  { id: 'divulgar', label: 'Divulgar' },
  { id: 'pedidos', label: 'Pedidos' },
  { id: 'loja', label: 'Loja' },
];
const isAdminTab = (value: string | null): value is AdminTab => ADMIN_TABS.some(tab => tab.id === value);

const BULK_CATEGORIES = CATEGORIES.filter(c => ['rings', 'earrings', 'necklaces', 'bracelets'].includes(c.id));

const FEATURE_OPTIONS = ['Prata 925', 'Banhado a Ródio', 'Banhado a Ouro', 'Esculpido', 'Polido', 'Geométrico'];

const PRODUCT_IMAGES_BUCKET_PREFIX = '/storage/v1/object/public/product-images/';

/** Caminho do arquivo dentro do bucket, ou null se a URL não for do nosso Storage. */
const storagePathOf = (url: string): string | null => {
  try {
    const { pathname } = new URL(url);
    return pathname.startsWith(PRODUCT_IMAGES_BUCKET_PREFIX)
      ? decodeURIComponent(pathname.slice(PRODUCT_IMAGES_BUCKET_PREFIX.length))
      : null;
  } catch {
    return null;
  }
};

const parseFeatures = (value: string): string[] => value.split(',').map(f => f.trim()).filter(Boolean);

const withCurrencyPrefix = (value: string): string => `R$ ${value.replace(/R\$\s*/g, '').trimStart()}`;

export const Admin: React.FC = () => {
  const isMountedRef = useRef(true);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Acesso: só role = 'admin' (verificado no banco pelo RLS; aqui é só a guarda de UI)
  const { isAdmin, isAuthReady, signOut } = useAuth();

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('aba');
  const tab: AdminTab = isAdminTab(tabParam) ? tabParam : 'catalogo';
  const goToTab = useCallback((next: AdminTab) => {
    setSearchParams(next === 'catalogo' ? {} : { aba: next });
    window.scrollTo({ top: 0 });
  }, [setSearchParams]);

  // DB State
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);

  // Form state
  const [isEditing, setIsEditing] = useState(false);
  const [currentId, setCurrentId] = useState('');
  const [formData, setFormData] = useState<ProductFormData>(EMPTY_FORM);
  const [bundledItems, setBundledItems] = useState<BundledItemFormData[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [uploadingHero, setUploadingHero] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [sharingProduct, setSharingProduct] = useState<Product | null>(null);
  const [bulkCategory, setBulkCategory] = useState('rings');
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const closeShareSheet = useCallback(() => setSharingProduct(null), []);
  const [instagramStatus, setInstagramStatus] = useState<InstagramStatus | null>(null);
  const [instagramStatusError, setInstagramStatusError] = useState('');
  // Seleção de várias peças (na ordem dos toques) para compartilhar ou publicar Stories em sequência
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchStoryProducts, setBatchStoryProducts] = useState<Product[] | null>(null);
  const [batchShareProducts, setBatchShareProducts] = useState<Product[] | null>(null);

  const toggleSelection = (id: string): void => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  const stopSelecting = (): void => {
    setIsSelecting(false);
    setSelectedIds([]);
  };

  const selectedProducts = (): Product[] => {
    const byId = new Map(products.map(p => [p.id, p]));
    return selectedIds.map(id => byId.get(id)).filter((p): p is Product => Boolean(p));
  };

  const closeBatchStories = useCallback(() => {
    setBatchStoryProducts(null);
    setIsSelecting(false);
    setSelectedIds([]);
  }, []);

  // Fechar o compartilhamento mantém a seleção: dá para mandar as mesmas peças para outro lugar.
  const closeBatchShare = useCallback(() => setBatchShareProducts(null), []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetchInstagramStatus()
      .then(next => {
        if (!cancelled) setInstagramStatus(next);
      })
      .catch((error: unknown) => {
        if (!cancelled) setInstagramStatusError(error instanceof Error ? error.message : 'Não foi possível verificar o Instagram');
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const showStatus = useCallback((text: string, kind: StatusMessage['kind'] = 'success') => {
    if (!isMountedRef.current) return;
    setStatus({ text, kind });
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    statusTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) setStatus(null);
    }, 3200);
  }, []);

  const fetchProducts = useCallback(async (signal?: AbortSignal): Promise<void> => {
    await Promise.resolve();

    if (!isMountedRef.current) {
      return;
    }

    setLoading(true);
    if (!hasSupabaseKeys) {
      setLoading(false);
      return;
    }

    const run = (ordered: boolean) => {
      const base = supabase.from('products').select('*');
      const query = ordered ? base.order('created_at', { ascending: false }) : base;
      return signal ? query.abortSignal(signal) : query;
    };
    let { data, error } = await run(true);
    // Fallback enquanto a coluna created_at não foi migrada no banco
    if (error?.code === '42703') {
      ({ data, error } = await run(false));
    }
    if (signal?.aborted || !isMountedRef.current) {
      return;
    }

    if (!error && data) {
      setProducts(data.map(mapProductRecord).filter((product): product is Product => product !== null));
    }
    setLoading(false);
  }, []);

  const fetchOrders = useCallback(async (signal?: AbortSignal): Promise<void> => {
    if (!isMountedRef.current) {
      return;
    }

    setLoadingOrders(true);
    if (!hasSupabaseKeys) {
      setLoadingOrders(false);
      return;
    }

    const query = supabase.from('orders').select('*').order('created_at', { ascending: false });
    const { data, error } = signal ? await query.abortSignal(signal) : await query;
    if (signal?.aborted || !isMountedRef.current) {
      return;
    }

    if (!error && data) {
      setOrders(data.map(mapOrderRecord).filter((order): order is Order => order !== null));
    }
    setLoadingOrders(false);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    const abortController = new AbortController();

    const fetchHeroImage = async (): Promise<void> => {
      if (!hasSupabaseKeys) {
        return;
      }

      const { data } = await supabase
        .from('settings')
        .select('value')
        .eq('id', 'hero_image_url')
        .abortSignal(abortController.signal)
        .single();

      if (!isMountedRef.current || abortController.signal.aborted) {
        return;
      }

      if (data && typeof data.value === 'string') {
        setHeroImageUrl(data.value);
      }
    };

    void fetchHeroImage();

    return () => {
      isMountedRef.current = false;
      abortController.abort();
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    const abortController = new AbortController();
    queueMicrotask(() => {
      void fetchProducts(abortController.signal);
      void fetchOrders(abortController.signal);
    });

    return () => abortController.abort();
  }, [fetchProducts, fetchOrders, isAdmin]);

  const handleHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.item(0);
    if (!file || !hasSupabaseKeys) return;

    setUploadingHero(true);
    const compressed = await compressImage(file, { maxDimension: 1920 });
    const fileExt = compressed.type === 'image/webp' ? 'webp' : file.name.split('.').pop();
    const filePath = `mivie/hero_${Math.random()}.${fileExt}`;
    const { error: uploadError } = await supabase.storage
      .from('product-images')
      .upload(filePath, compressed, { contentType: compressed.type, cacheControl: '31536000' });

    if (!uploadError) {
      const { data: urlData } = supabase.storage.from('product-images').getPublicUrl(filePath);
      const newUrl = urlData.publicUrl;

      const { error: updateError } = await supabase
        .from('settings')
        .upsert({ id: 'hero_image_url', value: newUrl }, { onConflict: 'id' });

      if (!updateError) {
        if (isMountedRef.current) {
          setHeroImageUrl(newUrl);
        }
        showStatus('Foto do hero atualizada');
      } else {
        console.error('Erro settings:', updateError);
        showStatus(`Erro ao salvar no banco: ${updateError.message}`, 'error');
      }
    } else {
      showStatus('Erro ao enviar a imagem do hero', 'error');
    }
    if (isMountedRef.current) {
      setUploadingHero(false);
    }
  };

  const handleLogout = async (): Promise<void> => {
    await signOut();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>): void => {
    const { name, value, type } = e.target;
    const val = type === 'checkbox' ? (e.target as HTMLInputElement).checked : (name === 'price' ? withCurrencyPrefix(value) : value);
    setFormData(prev => ({ ...prev, [name]: val }));
  };

  const featureOptions = useMemo(() => {
    const options = new Set(FEATURE_OPTIONS);
    products.forEach(p => (p.features ?? []).forEach(f => options.add(f)));
    parseFeatures(formData.features).forEach(f => options.add(f));
    return [...options];
  }, [products, formData.features]);

  const toggleFeature = (feature: string): void => {
    setFormData(prev => {
      const current = parseFeatures(prev.features);
      const next = current.includes(feature) ? current.filter(f => f !== feature) : [...current, feature];
      return { ...prev, features: next.join(', ') };
    });
  };

  const addBundledItem = (): void => {
    setBundledItems(prev => [...prev, { id: crypto.randomUUID(), name: '', price: 'R$ ' }]);
  };

  const updateBundledItem = (index: number, field: 'name' | 'price', value: string): void => {
    setBundledItems(prev => prev.map((item, itemIndex) => (
      itemIndex === index ? { ...item, [field]: field === 'price' ? withCurrencyPrefix(value) : value } : item
    )));
  };

  const removeBundledItem = (index: number): void => {
    setBundledItems(prev => prev.filter((_, itemIndex) => itemIndex !== index));
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.item(0);
    if (!file || !hasSupabaseKeys) return;

    setUploadingImage(true);
    const [compressed, dominantColor] = await Promise.all([
      compressImage(file, { maxDimension: 1600 }),
      dominantColorOf(file),
    ]);
    const fileExt = compressed.type === 'image/webp' ? 'webp' : file.name.split('.').pop();
    const filePath = `mivie/${Math.random()}.${fileExt}`;
    const { error: uploadError } = await supabase.storage
      .from('product-images')
      .upload(filePath, compressed, { contentType: compressed.type, cacheControl: '31536000' });

    if (!uploadError) {
      const { data } = supabase.storage.from('product-images').getPublicUrl(filePath);
      if (isMountedRef.current) {
        setFormData(prev => ({ ...prev, imageUrl: data.publicUrl, dominantColor: dominantColor ?? '' }));
      }
    } else {
      showStatus('Erro ao enviar a imagem', 'error');
    }
    if (isMountedRef.current) {
      setUploadingImage(false);
    }
  };

  const startEdit = (product: Product): void => {
    setIsEditing(true);
    setCurrentId(product.id);
    setFormData({
      name: product.name,
      category: product.category,
      price: product.price,
      discountPercent: hasDiscount(product.discountPercent) ? String(product.discountPercent) : '',
      imageUrl: product.imageUrl,
      dominantColor: product.dominantColor || '',
      collectionId: product.collectionId || '',
      features: product.features?.join(', ') ?? '',
      stock: product.stock != null ? String(product.stock) : '',
      isBundle: product.isBundle || false
    });
    setBundledItems(product.bundledProducts?.map(p => ({ id: p.id, name: p.name, price: p.price })) ?? []);
    goToTab('nova');
  };

  const resetForm = (): void => {
    setIsEditing(false);
    setCurrentId('');
    setFormData(EMPTY_FORM);
    setBundledItems([]);
  };

  const submitForm = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!hasSupabaseKeys) return;
    const features = parseFeatures(formData.features);
    if (features.length === 0) {
      showStatus('Selecione ao menos uma tag', 'error');
      return;
    }

    const discount = Number(formData.discountPercent.replace(',', '.'));
    const payload: ProductPayload = {
      name: formData.name,
      category: formData.category,
      price: formData.price,
      discountPercent: hasDiscount(discount) ? discount : null,
      imageUrl: formData.imageUrl,
      dominantColor: formData.dominantColor,
      collectionId: formData.collectionId,
      features,
      stock: formData.stock.trim() === '' ? null : Math.max(0, Math.floor(Number(formData.stock)) || 0),
      isBundle: formData.isBundle,
      bundledProducts: formData.isBundle ? bundledItems.map(item => ({
        id: item.id,
        name: item.name,
        price: item.price,
        features
      })) : []
    };

    if (isEditing) {
      const { error } = await supabase.from('products').update(payload).eq('id', currentId);
      if (error) {
        console.error('Erro ao atualizar:', error);
        showStatus(`Erro ao atualizar: ${error.message}`, 'error');
        return;
      }
    } else {
      const { error } = await supabase.from('products').insert([payload]);
      if (error) {
        console.error('Erro ao inserir:', error);
        showStatus(`Erro ao inserir: ${error.message}`, 'error');
        return;
      }
    }

    if (!isMountedRef.current) {
      return;
    }

    const wasEditing = isEditing;
    resetForm();
    void fetchProducts();
    showStatus('Peça salva no catálogo');
    if (wasEditing) goToTab('catalogo');
  };

  const deleteProduct = async (id: string): Promise<void> => {
    if (!id) {
      return;
    }

    if (confirm('Deseja mesmo excluir esta jóia do catálogo?') && hasSupabaseKeys) {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) {
        console.error('Erro ao excluir:', error);
        showStatus(`Erro ao excluir: ${error.message}`, 'error');
        return;
      }

      // Remove a foto do bucket, a menos que outra peça ou o banner ainda a usem.
      const imageUrl = products.find(p => p.id === id)?.imageUrl ?? '';
      const imagePath = storagePathOf(imageUrl);
      const isShared = imageUrl === heroImageUrl || products.some(p => p.id !== id && p.imageUrl === imageUrl);
      if (imagePath && !isShared) {
        const { error: storageError } = await supabase.storage.from('product-images').remove([imagePath]);
        if (storageError) {
          console.warn('Peça excluída, mas a foto ficou no Storage:', storageError);
        }
      }

      if (isMountedRef.current) {
        showStatus('Peça removida do catálogo');
        void fetchProducts();
      }
    }
  };

  /**
   * Upload em lote: cada foto vira um rascunho (fora da loja) com a categoria
   * escolhida. Nome, preço e quantidade são completados depois em "A completar".
   */
  const handleBulkUpload = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || !hasSupabaseKeys) return;

    let done = 0;
    let failed = 0;
    setBulkProgress({ done, total: files.length, failed });

    // Uma por vez: compressão em canvas de várias fotos em paralelo trava celular.
    for (const file of files) {
      try {
        const [compressed, dominantColor] = await Promise.all([
          compressImage(file, { maxDimension: 1600 }),
          dominantColorOf(file),
        ]);
        const fileExt = compressed.type === 'image/webp' ? 'webp' : file.name.split('.').pop();
        const filePath = `mivie/${crypto.randomUUID()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
          .from('product-images')
          .upload(filePath, compressed, { contentType: compressed.type, cacheControl: '31536000' });
        if (uploadError) throw uploadError;

        const { data } = supabase.storage.from('product-images').getPublicUrl(filePath);
        const { error: insertError } = await supabase.from('products').insert([{
          name: '',
          category: bulkCategory,
          price: 'R$ ',
          imageUrl: data.publicUrl,
          dominantColor: dominantColor ?? '',
          features: [],
          stock: null,
          isDraft: true,
        }]);
        if (insertError) throw insertError;
        done++;
      } catch (error) {
        console.error('Falha no upload em lote:', file.name, error);
        failed++;
      }
      if (isMountedRef.current) setBulkProgress({ done, total: files.length, failed });
    }

    if (!isMountedRef.current) return;
    setBulkProgress(null);
    await fetchProducts();
    if (failed > 0) {
      showStatus(`${done} enviadas, ${failed} com erro`, 'error');
    } else {
      showStatus(`${done} ${done === 1 ? 'foto enviada' : 'fotos enviadas'}`);
    }
    if (done > 0) goToTab('completar');
  };

  const publishDraft = async (id: string, completion: DraftCompletion): Promise<boolean> => {
    const { error } = await supabase
      .from('products')
      .update({ ...completion, isDraft: false })
      .eq('id', id);
    if (error) {
      console.error('Erro ao publicar rascunho:', error);
      showStatus(`Erro ao publicar: ${error.message}`, 'error');
      return false;
    }
    if (isMountedRef.current) {
      setProducts(prev => prev.map(p => (p.id === id ? { ...p, ...completion, isDraft: false } : p)));
      showStatus('Peça publicada na loja');
    }
    return true;
  };

  const adjustStock = async (product: Product, delta: number): Promise<void> => {
    if (product.stock == null || !hasSupabaseKeys) return;
    const previousStock = product.stock;
    const newStock = Math.max(0, previousStock + delta);
    if (newStock === previousStock) return;

    navigator.vibrate?.(30);
    setProducts(prev => prev.map(p => (p.id === product.id ? { ...p, stock: newStock } : p)));

    const { error } = await supabase.from('products').update({ stock: newStock }).eq('id', product.id);
    if (error && isMountedRef.current) {
      setProducts(prev => prev.map(p => (p.id === product.id ? { ...p, stock: previousStock } : p)));
      showStatus('Erro ao atualizar estoque', 'error');
    }
  };

  const publishedProducts = products.filter(p => !p.isDraft);
  const draftProducts = products.filter(p => p.isDraft);
  const tabCounts: Partial<Record<AdminTab, number>> = {
    catalogo: publishedProducts.length,
    completar: draftProducts.length,
    pedidos: orders.length,
  };

  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-background text-on-surface flex items-center justify-center">
        <p className="animate-pulse font-label text-[0.65rem] uppercase tracking-[0.3em] text-on-surface-variant">Carregando sessão</p>
      </div>
    );
  }

  // Sem conta admin: login/conta unificados em /conta
  if (!isAdmin) {
    return <Navigate to="/conta?next=/admin" replace />;
  }

  // --- DASHBOARD VIEW ---
  return (
    <div className="min-h-screen overflow-x-clip bg-background text-on-surface">
      <Header />

      {status && (
        <div
          role="status"
          className={`fixed bottom-24 left-1/2 z-[70] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 border px-5 py-3 text-center font-label text-[0.65rem] uppercase tracking-[0.2em] shadow-lg backdrop-blur-md animate-fade-up md:bottom-8 ${
            status.kind === 'error'
              ? 'border-error/30 bg-error/10 text-error'
              : 'border-primary/20 bg-surface-container-lowest/95 text-on-surface'
          }`}
        >
          {status.text}
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 pb-32 pt-24 md:px-8">
        <div className="animate-fade-up mb-12 flex items-end justify-between border-b hairline pb-6">
          <div>
            <p className="font-label text-[0.65rem] uppercase tracking-[0.35em] text-on-surface-variant">
              Nº 04 <span className="mx-2 opacity-40">—</span> Administração
            </p>
            <h1 className="mt-3 font-headline italic text-3xl sm:text-4xl">Painel Mivi</h1>
          </div>
          <button
            onClick={handleLogout}
            type="button"
            aria-label="Desconectar do painel"
            className="interactive-icon h-11 w-11 shrink-0 rounded-full text-on-surface-variant active:bg-error/10 active:text-error"
          >
            <LogOut className="h-5 w-5 stroke-[1.5]" />
          </button>
        </div>

        <nav
          aria-label="Seções do painel"
          className="sticky top-[calc(4rem+env(safe-area-inset-top))] z-30 -mx-4 mb-8 overflow-x-auto border-b hairline bg-background/90 px-4 backdrop-blur-md md:top-20 md:mx-0 md:px-0"
        >
          <div className="flex min-w-max gap-1 py-2">
            {ADMIN_TABS.map(item => {
              const count = tabCounts[item.id];
              const isActive = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => goToTab(item.id)}
                  className={`flex h-10 items-center gap-1.5 rounded-full px-4 font-label text-[0.6rem] uppercase tracking-[0.2em] transition-colors ${
                    isActive ? 'bg-on-surface text-surface-bright' : 'text-on-surface-variant active:bg-surface-container'
                  }`}
                >
                  {item.label}
                  {count != null && count > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-body text-[0.6rem] tabular-nums tracking-normal ${
                        item.id === 'completar'
                          ? 'bg-error text-white'
                          : isActive ? 'bg-surface-bright/20' : 'bg-surface-container'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {tab === 'catalogo' && (
          <>
          {/* Seção 05 — Catálogo */}
          <section className="animate-fade-up" style={{ animationDelay: '240ms' }}>
            <div className="mb-6 flex items-baseline justify-between border-b hairline pb-3">
              <div className="flex items-baseline gap-2">
                <h2 className="font-headline italic text-xl">Catálogo</h2>
              </div>
              <div className="flex items-baseline gap-4">
                {!loading && publishedProducts.length > 0 && (
                  <span className="font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant">
                    {publishedProducts.length} {publishedProducts.length === 1 ? 'peça' : 'peças'}
                  </span>
                )}
                {publishedProducts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => (isSelecting ? stopSelecting() : setIsSelecting(true))}
                    className="font-label text-[0.6rem] uppercase tracking-[0.2em] text-primary"
                  >
                    {isSelecting ? 'Cancelar' : 'Selecionar'}
                  </button>
                )}
              </div>
            </div>

            {loading ? (
              <p className="animate-pulse py-10 text-center font-label text-[0.65rem] uppercase tracking-[0.3em] text-on-surface-variant">
                Carregando catálogo
              </p>
            ) : publishedProducts.length === 0 ? (
              <div className="border-y hairline py-16 text-center">
                <p className="font-headline italic text-lg text-on-surface-variant">Nenhuma peça no catálogo</p>
                <p className="mt-3 font-label text-[0.6rem] uppercase tracking-[0.25em] text-outline">Cadastre a primeira jóia no formulário</p>
              </div>
            ) : (
              <ul className="divide-y divide-outline-variant/30">
                {publishedProducts.map(p => {
                  const selectionOrder = selectedIds.indexOf(p.id) + 1;
                  return (
                  <li key={p.id} className="flex gap-4 py-4">
                    {isSelecting && (
                      <button
                        type="button"
                        aria-pressed={selectionOrder > 0}
                        aria-label={selectionOrder > 0 ? `Tirar ${p.name} da seleção` : `Incluir ${p.name} na seleção`}
                        disabled={!p.imageUrl}
                        onClick={() => toggleSelection(p.id)}
                        className="relative flex w-8 shrink-0 items-center justify-center self-stretch text-primary disabled:opacity-30"
                      >
                        {selectionOrder > 0 ? (
                          <>
                            <SquareCheck className="h-6 w-6" />
                            <span className="absolute -right-1 top-1/2 -translate-y-6 rounded-full bg-primary px-1.5 font-body text-[0.6rem] tabular-nums text-on-primary">
                              {selectionOrder}
                            </span>
                          </>
                        ) : (
                          <Square className="h-6 w-6 text-outline" />
                        )}
                      </button>
                    )}
                    <img src={optimizedImageUrl(p.imageUrl, 160)} loading="lazy" decoding="async" className="h-20 w-16 shrink-0 rounded-sm object-cover" alt={p.name} />

                    <div className="min-w-0 flex-1">
                      <p className="truncate font-headline text-base">{p.name}</p>
                      <p className="mt-0.5 font-label text-[0.55rem] uppercase tracking-[0.2em] text-outline">{categoryLabelOf(p.category)}</p>
                      <PriceTag price={displayPriceOf(p).price} discountPercent={p.discountPercent} size="sm" className="mt-1.5" />
                    </div>

                    <div className="flex shrink-0 flex-col items-end justify-between gap-2">
                      <div className="flex gap-1">
                        <button type="button" aria-label={`Divulgar ${p.name} no Instagram`} onClick={() => setSharingProduct(p)} disabled={!p.imageUrl} className="interactive-icon h-10 w-10 rounded-full text-on-surface-variant active:bg-primary/10 active:text-primary disabled:opacity-30">
                          <Share2 className="h-4 w-4" />
                        </button>
                        <button type="button" aria-label={`Editar ${p.name}`} onClick={() => startEdit(p)} className="interactive-icon h-10 w-10 rounded-full text-on-surface-variant active:bg-primary/10 active:text-primary">
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button type="button" aria-label={`Excluir ${p.name}`} onClick={() => deleteProduct(p.id)} className="interactive-icon h-10 w-10 rounded-full text-on-surface-variant active:bg-error/10 active:text-error">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {p.stock == null ? (
                        <span className="pr-1 font-label text-[0.55rem] uppercase tracking-[0.2em] text-outline-variant">Livre</span>
                      ) : (
                        <div className="flex items-center gap-1 rounded-full bg-surface-container px-1 py-0.5">
                          <button
                            type="button"
                            aria-label={`Diminuir estoque de ${p.name}`}
                            disabled={p.stock === 0}
                            onClick={() => void adjustStock(p, -1)}
                            className="interactive-icon h-9 w-9 rounded-full text-on-surface-variant active:bg-error/10 active:text-error disabled:opacity-30"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className={`w-6 text-center font-body text-sm tabular-nums ${p.stock === 0 ? 'font-medium text-error' : ''}`}>
                            {p.stock}
                          </span>
                          <button
                            type="button"
                            aria-label={`Aumentar estoque de ${p.name}`}
                            onClick={() => void adjustStock(p, 1)}
                            className="interactive-icon h-9 w-9 rounded-full text-on-surface-variant active:bg-primary/10 active:text-primary"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                  );
                })}
              </ul>
            )}
          </section>
          </>
        )}

        {tab === 'nova' && (
          <>
          <section className="animate-fade-up mx-auto mb-10 max-w-xl">
            <div className="mb-4 flex items-baseline gap-2">
              <h2 className="font-headline italic text-xl">Várias fotos de uma vez</h2>
            </div>
            <div className="space-y-4 border hairline bg-surface-container-lowest p-5">
              <p className="font-body text-sm font-light text-on-surface-variant">
                Escolha várias fotos da galeria. Elas ficam guardadas fora da loja até você completar nome, preço e quantidade em "A completar".
              </p>
              <div>
                <label className={LABEL_CLASS} htmlFor="bulk-category">Categoria das fotos</label>
                <select
                  id="bulk-category"
                  value={bulkCategory}
                  onChange={e => setBulkCategory(e.target.value)}
                  disabled={bulkProgress !== null}
                  className={INPUT_CLASS}
                >
                  {BULK_CATEGORIES.map(c => (
                    <option key={c.id} value={c.id}>{c.label}</option>
                  ))}
                </select>
              </div>
              {bulkProgress ? (
                <div className="space-y-2" aria-live="polite">
                  <p className="font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant">
                    Enviando {Math.min(bulkProgress.done + bulkProgress.failed + 1, bulkProgress.total)} de {bulkProgress.total}
                  </p>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-container">
                    <div
                      className="h-full bg-primary transition-[width] duration-300"
                      style={{ width: `${((bulkProgress.done + bulkProgress.failed) / bulkProgress.total) * 100}%` }}
                    />
                  </div>
                  <p className="font-body text-xs text-on-surface-variant">Mantenha esta tela aberta até terminar.</p>
                </div>
              ) : (
                <label className="interactive-surface flex h-14 w-full cursor-pointer items-center justify-center gap-2 bg-primary font-label text-xs uppercase tracking-[0.2em] text-on-primary active:bg-primary-dim">
                  <Images className="h-5 w-5" />
                  Escolher fotos
                  <input type="file" className="hidden" accept="image/*" multiple onChange={e => void handleBulkUpload(e)} aria-label="Escolher várias fotos" />
                </label>
              )}
            </div>
          </section>

          {/* Seção 04 — Formulário */}
          <section className="animate-fade-up mx-auto max-w-xl" style={{ animationDelay: '160ms' }}>
            <div className="mb-6 flex items-baseline gap-2">
              <h2 className="font-headline italic text-xl">{isEditing ? 'Atualizar Jóia' : 'Nova Jóia'}</h2>
            </div>

            <form onSubmit={submitForm} className="space-y-5 border hairline bg-surface-container-lowest p-5 sm:p-6">
              <div>
                <span className={LABEL_CLASS}>Foto do Produto</span>
                {formData.imageUrl ? (
                  <div className="relative mb-2">
                    <img src={formData.imageUrl} className="h-44 w-full object-cover" alt={`Prévia de ${formData.name || 'produto'}`} />
                    <button
                      type="button"
                      aria-label="Remover foto do produto"
                      onClick={() => setFormData(prev => ({ ...prev, imageUrl: '' }))}
                      className="interactive-icon absolute right-2 top-2 h-10 w-10 rounded-full bg-error text-on-error"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <label className="flex h-36 cursor-pointer flex-col items-center justify-center border border-dashed hairline transition-colors active:bg-surface-variant/30">
                    {uploadingImage ? (
                      <span className="animate-pulse font-label text-[0.65rem] uppercase tracking-[0.25em] text-on-surface-variant">Enviando</span>
                    ) : (
                      <>
                        <UploadCloud className="mb-2 h-7 w-7 stroke-1 text-outline" />
                        <span className="font-label text-[0.65rem] uppercase tracking-[0.2em] text-outline">Enviar Foto</span>
                      </>
                    )}
                    <input type="file" className="hidden" accept="image/*" onChange={handleImageUpload} disabled={uploadingImage} aria-label="Enviar foto do produto" />
                  </label>
                )}
              </div>

              <div>
                <label htmlFor="product-name" className={LABEL_CLASS}>Nome da Jóia</label>
                <input id="product-name" required type="text" name="name" value={formData.name} onChange={handleInputChange} className={INPUT_CLASS} />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="product-price" className={LABEL_CLASS}>Preço</label>
                  <input id="product-price" required placeholder="R$ 150,00" type="text" inputMode="decimal" name="price" value={formData.price} onChange={handleInputChange} className={INPUT_CLASS} />
                </div>
                <div>
                  <label htmlFor="product-stock" className={LABEL_CLASS}>Estoque</label>
                  <input id="product-stock" type="number" min="0" step="1" inputMode="numeric" placeholder="Livre" name="stock" value={formData.stock} onChange={handleInputChange} className={INPUT_CLASS} />
                </div>
              </div>

              <div>
                <label htmlFor="product-discount" className={LABEL_CLASS}>Desconto (%)</label>
                <input id="product-discount" type="number" min="0" max="99" step="0.01" inputMode="decimal" placeholder="Sem desconto" name="discountPercent" value={formData.discountPercent} onChange={handleInputChange} className={INPUT_CLASS} />
                {hasDiscount(Number(formData.discountPercent)) && (
                  <div className="mt-2 flex items-center justify-between bg-surface-variant/20 px-4 py-3">
                    <span className="font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant">Prévia na loja</span>
                    <PriceTag price={formData.price} discountPercent={Number(formData.discountPercent)} className="items-end" />
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="product-category" className={LABEL_CLASS}>Categoria</label>
                <select id="product-category" name="category" value={formData.category} onChange={handleInputChange} className={INPUT_CLASS}>
                  <option value="rings">Anéis</option>
                  <option value="earrings">Brincos</option>
                  <option value="necklaces">Colares</option>
                  <option value="bracelets">Pulseiras</option>
                </select>
              </div>

              <div>
                <span className={LABEL_CLASS}>Tags (toque para selecionar)</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Tags do produto">
                  {featureOptions.map(feature => {
                    const isSelected = parseFeatures(formData.features).includes(feature);
                    return (
                      <button
                        key={feature}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleFeature(feature)}
                        className={`mobile-tap-highlight touch-manipulation border px-3 py-2 font-label text-[0.6rem] uppercase tracking-[0.15em] transition-colors active:scale-95 ${
                          isSelected
                            ? 'border-primary bg-primary text-on-primary'
                            : 'hairline bg-surface text-on-surface-variant'
                        }`}
                      >
                        {feature}
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="font-body text-[0.7rem] font-light text-outline">
                Estoque vazio = peça sempre disponível, sem controle de quantidade.
              </p>

              <div className="flex items-center gap-3 border-t hairline pt-4">
                <input
                  type="checkbox"
                  id="isBundle"
                  name="isBundle"
                  checked={formData.isBundle}
                  onChange={handleInputChange}
                  className="h-5 w-5 accent-primary"
                />
                <label htmlFor="isBundle" className="font-label text-[0.6rem] uppercase tracking-[0.2em]">Foto com múltiplos produtos</label>
              </div>

              {formData.isBundle && (
                <div className="space-y-4 border-l-2 border-primary/20 py-2 pl-4">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-[0.6rem] uppercase tracking-[0.2em]">Produtos na foto</span>
                    <button
                      type="button"
                      aria-label="Adicionar item ao conjunto"
                      onClick={addBundledItem}
                      className="interactive-text font-label text-[0.6rem] uppercase tracking-[0.2em] text-primary"
                    >
                      + Adicionar
                    </button>
                  </div>

                  {bundledItems.map((item, index) => (
                    <div key={item.id} className="flex items-start gap-2 bg-surface-variant/20 p-2">
                      <div className="flex-1 space-y-2">
                        <input
                          aria-label={`Nome do item ${index + 1}`}
                          placeholder="Nome do Item"
                          value={item.name}
                          onChange={(e) => updateBundledItem(index, 'name', e.target.value)}
                          className="w-full border hairline bg-surface px-3 py-2 text-base focus:border-primary focus:outline-none"
                        />
                        <input
                          aria-label={`Preço do item ${index + 1}`}
                          placeholder="Preço (Ex: R$ 89,00)"
                          inputMode="decimal"
                          value={item.price}
                          onChange={(e) => updateBundledItem(index, 'price', e.target.value)}
                          className="w-full border hairline bg-surface px-3 py-2 text-base focus:border-primary focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={`Remover item ${item.name || index + 1}`}
                        onClick={() => removeBundledItem(index)}
                        className="interactive-icon h-10 w-10 text-error opacity-60 active:opacity-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}

                  {bundledItems.length === 0 && (
                    <p className="font-body text-[0.7rem] font-light italic text-on-surface-variant">Clique em adicionar para listar os itens desta foto.</p>
                  )}
                </div>
              )}

              <button type="submit" disabled={uploadingImage} className="interactive-surface flex w-full items-center justify-center gap-2 bg-primary py-4 font-label text-xs uppercase tracking-[0.2em] text-on-primary active:bg-primary-dim disabled:opacity-50">
                {isEditing ? <Edit2 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {isEditing ? 'Salvar Edição' : 'Publicar no Catálogo'}
              </button>

              {isEditing && (
                <button type="button" onClick={resetForm} className="interactive-surface w-full border hairline bg-transparent py-3 font-label text-[0.65rem] uppercase tracking-[0.2em] text-on-surface-variant">
                  Cancelar
                </button>
              )}
            </form>
          </section>

          </>
        )}

        {tab === 'completar' && (
          <section className="animate-fade-up mx-auto max-w-xl">
            <div className="mb-6 flex items-baseline justify-between border-b hairline pb-3">
              <h2 className="font-headline italic text-xl">A completar</h2>
              {draftProducts.length > 0 && (
                <span className="font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant">
                  {draftProducts.length} {draftProducts.length === 1 ? 'foto' : 'fotos'}
                </span>
              )}
            </div>
            <DraftQueue drafts={draftProducts} onPublish={publishDraft} onDelete={id => void deleteProduct(id)} />
          </section>
        )}

        {tab === 'divulgar' && (
          <section className="animate-fade-up mx-auto max-w-xl">
            <div className="mb-6 border-b hairline pb-3">
              <h2 className="font-headline italic text-xl">Post da loja</h2>
              <p className="mt-2 font-body text-sm font-light text-on-surface-variant">
                Monte um post com até 4 peças e o endereço do site para divulgar no Instagram e no WhatsApp.
              </p>
            </div>
            <PromoPostBuilder products={publishedProducts} instagramConnected={Boolean(instagramStatus?.connected)} />
          </section>
        )}

        {tab === 'pedidos' && (
          <>
        {/* Seção 02 — Pedidos recebidos pelo WhatsApp */}
        <section className="animate-fade-up mb-14" style={{ animationDelay: '120ms' }}>
          <div className="mb-6 flex items-baseline justify-between border-b hairline pb-3">
            <div className="flex items-baseline gap-2">
              <h2 className="font-headline italic text-xl">Pedidos</h2>
            </div>
            {!loadingOrders && orders.length > 0 && (
              <span className="font-label text-[0.6rem] uppercase tracking-[0.25em] text-on-surface-variant">
                {orders.length} {orders.length === 1 ? 'pedido' : 'pedidos'}
              </span>
            )}
          </div>

          {loadingOrders ? (
            <p className="animate-pulse py-10 text-center font-label text-[0.65rem] uppercase tracking-[0.3em] text-on-surface-variant">
              Carregando pedidos
            </p>
          ) : orders.length === 0 ? (
            <div className="border-y hairline py-16 text-center">
              <PackageSearch className="mx-auto mb-4 h-8 w-8 stroke-1 text-outline" />
              <p className="font-headline italic text-lg text-on-surface-variant">Nenhum pedido registrado</p>
              <p className="mt-3 font-label text-[0.6rem] uppercase tracking-[0.25em] text-outline">
                Pedidos aparecem aqui quando finalizados pelo WhatsApp
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-outline-variant/30">
              {orders.map(order => (
                <li key={order.code} className="py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <p className="font-headline text-base">{order.customerName}</p>
                    <span className="font-label text-[0.6rem] uppercase tracking-[0.2em] text-outline">{order.code}</span>
                  </div>
                  <p className="mt-1 font-label text-[0.55rem] uppercase tracking-[0.2em] text-outline-variant">
                    {order.createdAt
                      ? new Date(order.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
                      : ''}
                  </p>
                  <ul className="mt-2 space-y-0.5">
                    {order.items.map((item, index) => (
                      <li key={index} className="font-body text-sm font-light text-on-surface-variant">
                        {item.name} x{item.quantity} — {item.price}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 font-body text-sm">
                    <span className="text-on-surface-variant">Total: </span>
                    <span className="font-medium">{order.total}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

          </>
        )}

        {tab === 'loja' && (
          <>
        {/* Seção 01 — Banner Hero */}
        <section className="animate-fade-up mb-14" style={{ animationDelay: '80ms' }}>
          <div className="mb-6 flex items-baseline gap-2">
            <h2 className="font-headline italic text-xl">Banner da Página Inicial</h2>
          </div>
          <div className="flex flex-col gap-6 md:flex-row md:items-start">
            <div className="relative aspect-[21/9] w-full overflow-hidden bg-surface-variant md:w-1/2">
              {heroImageUrl && (
                <img src={heroImageUrl} className="h-full w-full object-cover" alt="Banner atual da página inicial" />
              )}
              {uploadingHero && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                  <span className="animate-pulse font-label text-[0.65rem] uppercase tracking-[0.3em] text-white">Atualizando</span>
                </div>
              )}
              <div aria-hidden="true" className="pointer-events-none absolute inset-2 border border-white/25" />
            </div>
            <div className="flex-1 space-y-4">
              <p className="font-body text-sm font-light text-on-surface-variant">
                Esta imagem aparece no topo da loja. Prefira fotos horizontais, claras e com o centro limpo — o título fica sobre ela.
              </p>
              <label className="interactive-surface inline-flex w-full cursor-pointer items-center justify-center gap-2 bg-primary px-6 py-4 font-label text-xs uppercase tracking-[0.2em] text-on-primary active:bg-primary-dim sm:w-auto">
                <UploadCloud className="h-4 w-4" />
                {uploadingHero ? 'Enviando...' : 'Trocar Foto do Hero'}
                <input type="file" className="hidden" accept="image/*" onChange={handleHeroUpload} disabled={uploadingHero} aria-label="Enviar foto do hero" />
              </label>
            </div>
          </div>
        </section>

        {/* Seção 03 — Conta do Instagram para publicar Stories */}
        <section className="animate-fade-up mb-14" style={{ animationDelay: '140ms' }}>
          <div className="mb-6 flex items-baseline gap-2">
            <h2 className="font-headline italic text-xl">Instagram</h2>
          </div>
          <InstagramSection
            status={instagramStatus}
            statusError={instagramStatusError}
            onStatusChange={next => { setInstagramStatus(next); setInstagramStatusError(''); }}
          />
        </section>

          </>
        )}
      </main>

      <BottomNavBar />

      {isSelecting && selectedIds.length > 0 && !batchStoryProducts && !batchShareProducts && (
        <div
          className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-3 rounded-full bg-on-surface py-2 pl-5 pr-2 text-surface-bright shadow-2xl md:bottom-6"
        >
          <span className="flex-1 font-label text-[0.6rem] uppercase tracking-[0.2em]">
            {selectedIds.length} {selectedIds.length === 1 ? 'peça' : 'peças'}
          </span>
          <button
            type="button"
            onClick={() => setBatchShareProducts(selectedProducts())}
            className="flex h-10 items-center gap-2 rounded-full px-3 font-label text-[0.6rem] uppercase tracking-[0.2em] text-surface-bright active:bg-surface-bright/10"
          >
            <Share2 className="h-4 w-4" />
            Compartilhar
          </button>
          {instagramStatus?.connected && (
            <button
              type="button"
              onClick={() => setBatchStoryProducts(selectedProducts())}
              className="flex h-10 items-center gap-2 rounded-full bg-surface-bright px-4 font-label text-[0.6rem] uppercase tracking-[0.2em] text-on-surface"
            >
              <Send className="h-4 w-4" />
              Stories
            </button>
          )}
        </div>
      )}

      {batchShareProducts && (
        <BatchShareSheet products={batchShareProducts} categoryLabelOf={categoryLabelOf} onClose={closeBatchShare} />
      )}

      {batchStoryProducts && (
        <BatchStoryPublisher products={batchStoryProducts} categoryLabelOf={categoryLabelOf} onClose={closeBatchStories} />
      )}

      {sharingProduct && (
        <ShareArtSheet
          product={sharingProduct}
          categoryLabel={categoryLabelOf(sharingProduct.category)}
          instagramConnected={Boolean(instagramStatus?.connected)}
          onClose={closeShareSheet}
        />
      )}
    </div>
  );
};
