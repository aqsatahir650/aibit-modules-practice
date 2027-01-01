'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

export interface ServiceFormValue {
  name: string;
  description: string;
  categoryId: string;
  price: number;
  duration: number;
}

interface ServiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialValue?: Partial<ServiceFormValue>;
  categories: Array<{ id: string; name: string; color?: string | null }>;
  onSubmit: (value: ServiceFormValue) => Promise<void> | void;
  title?: string;
  onRequestAddCategory?: () => void;
}

export function ServiceDialog({ open, onOpenChange, initialValue, categories, onSubmit, title, onRequestAddCategory }: ServiceDialogProps) {
  const [form, setForm] = useState<ServiceFormValue>({ name: '', description: '', categoryId: '', price: 0, duration: 30 });
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<'name' | 'category' | 'price' | 'duration', string>>>({});
  const errorInputClass = 'border-red-500 focus-visible:ring-red-500';

  useEffect(() => {
    setForm({
      name: initialValue?.name || '',
      description: initialValue?.description || '',
      categoryId: initialValue?.categoryId || '',
      price: typeof initialValue?.price === 'number' ? (initialValue!.price as number) : 0,
      duration: typeof initialValue?.duration === 'number' ? (initialValue!.duration as number) : 30,
    });
  }, [initialValue, open]);


  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const nextErrors: typeof errors = {};
    if (!form.name.trim()) {
      nextErrors.name = 'Service name is required';
    }
    if (!form.categoryId) {
      nextErrors.category = 'Choose a category';
    }
    if (!(form.price > 0)) {
      nextErrors.price = 'Price must be greater than zero';
    }
    if (form.duration < 30) {
      nextErrors.duration = 'Duration must be at least 30 minutes';
    }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});
    try {
      setSubmitting(true);
      await onSubmit(form);
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  }


  const hasName = Boolean(form.name.trim());
  const hasCategory = Boolean(form.categoryId);
  const hasValidPrice = form.price > 0;
  const hasValidDuration = form.duration >= 30;

  const canSubmit =
    hasName &&
    hasCategory &&
    hasValidPrice &&
    hasValidDuration &&
    !submitting;


  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (submitting) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md max-h-[92vh] min-h-0 w-[calc(100vw-2rem)] sm:w-full flex flex-col gap-0 overflow-hidden p-0">
        <div className="shrink-0 px-4 sm:px-5 pt-4 sm:pt-5 pb-2">
          <DialogHeader className="space-y-0">
            <DialogTitle className="text-lg sm:text-xl font-semibold break-words pr-8">{title || 'Add New Service'}</DialogTitle>
          </DialogHeader>
        </div>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col min-w-0 overflow-hidden">
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 pb-3 space-y-3">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="svc-name" className="text-xs font-medium">Service name</Label>
              <span className="text-[10px] text-slate-400 shrink-0">Required</span>
            </div>
            <Input
              id="svc-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              disabled={submitting}
              className={`text-sm h-9 ${errors.name ? errorInputClass : ''}`}
            />
            {errors.name && <p className="text-[11px] leading-tight text-red-600">{errors.name}</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="svc-category" className="text-xs font-medium">Category</Label>
            <Select
              value={form.categoryId}
              onValueChange={(v) => {
                if (v === '__add__') {
                  onRequestAddCategory && onRequestAddCategory();
                  return;
                }
                setForm({ ...form, categoryId: v });
              }}
            >
              <SelectTrigger className={`text-sm h-9 ${errors.category ? errorInputClass : ''}`}>
                <SelectValue placeholder="Select a category" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
                <SelectItem value="__add__">
                  <div className="text-[var(--admin-blue)]">+ Add new category</div>
                </SelectItem>
              </SelectContent>
            </Select>
            {errors.category && <p className="text-[11px] leading-tight text-red-600">{errors.category}</p>}
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="svc-desc" className="text-xs font-medium">Description</Label>
              <span className="text-[10px] text-slate-400 shrink-0">Optional</span>
            </div>
            <Textarea id="svc-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} className="text-sm min-h-[72px] py-2" />
          </div>
          <div className="grid grid-cols-2 gap-2 min-w-0">
            <div className="space-y-1">
              <Label htmlFor="svc-price" className="text-xs font-medium">Price ($)</Label>
              <Input
                id="svc-price"
                type="number"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: parseFloat(e.target.value || '0') })}
                required
                min="0.01"
                className={`text-sm h-9 ${errors.price ? errorInputClass : ''}`}
              />
              {errors.price && <p className="text-[11px] leading-tight text-red-600">{errors.price}</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="svc-duration" className="text-xs font-medium">Duration (min)</Label>
              <Input
                id="svc-duration"
                type="number"
                min="30"
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: parseInt(e.target.value || '30') })}
                required
                className={`text-sm h-9 ${errors.duration ? errorInputClass : ''}`}
              />
              {errors.duration && <p className="text-[11px] leading-tight text-red-600">{errors.duration}</p>}
            </div>
          </div>
          </div>

          <div className="shrink-0 border-t border-slate-200 bg-background px-4 sm:px-5 py-3">
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto text-xs h-8"
                disabled={submitting}
                onClick={() => {
                  if (submitting) return;
                  onOpenChange(false);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit}
                className={`w-full sm:w-auto text-xs h-8 ${!canSubmit ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Creating…
                  </>
                ) : (
                  'Create'
                )}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
