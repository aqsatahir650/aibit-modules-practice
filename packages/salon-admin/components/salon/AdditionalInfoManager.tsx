'use client';

import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, Trash2, Edit, GripVertical, Search, Info } from 'lucide-react';
import { toast } from 'sonner';
import {
  getIconForText,
  getSuggestedIcons,
  getIconComponent,
  getAllAvailableIcons,
  popularIcons,
} from '@/lib/icon-mapper';

interface Amenity {
  id: string;
  title: string;
  icon: string;
  description?: string;
  order: number;
}

interface AdditionalInfoManagerProps {
  salonId: string;
  initialData?: { amenities: Amenity[] };
  onSave?: (data: { amenities: Amenity[] }) => Promise<void>;
}

function normalizeAmenities(data?: { amenities?: unknown }): Amenity[] {
  if (!data?.amenities || !Array.isArray(data.amenities)) {
    return [];
  }

  return data.amenities.filter(
    (amenity): amenity is Amenity =>
      Boolean(amenity) &&
      typeof amenity === 'object' &&
      typeof (amenity as Amenity).id === 'string' &&
      typeof (amenity as Amenity).title === 'string'
  );
}

export default function AdditionalInfoManager({
  salonId,
  initialData,
  onSave,
}: AdditionalInfoManagerProps) {
  const [amenities, setAmenities] = useState<Amenity[]>(normalizeAmenities(initialData));
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);
  const [editingAmenity, setEditingAmenity] = useState<Amenity | null>(null);
  const [deletingAmenityId, setDeletingAmenityId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Form state
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formIcon, setFormIcon] = useState('Info');
  const [suggestedIcons, setSuggestedIcons] = useState<string[]>([]);

  // Icon picker state
  const [iconSearchQuery, setIconSearchQuery] = useState('');
  const [allIcons, setAllIcons] = useState<string[]>([]);

  useEffect(() => {
    setAllIcons(getAllAvailableIcons());
  }, []);

  useEffect(() => {
    setAmenities(normalizeAmenities(initialData));
  }, [initialData]);

  // Update icon and suggestions when title changes
  useEffect(() => {
    if (formTitle.trim()) {
      const autoIcon = getIconForText(formTitle);
      setFormIcon(autoIcon);
      setSuggestedIcons(getSuggestedIcons(formTitle));
    } else {
      setSuggestedIcons(['Info', 'Wifi', 'ParkingCircle', 'Coffee']);
    }
  }, [formTitle]);

  const resetForm = () => {
    setFormTitle('');
    setFormDescription('');
    setFormIcon('Info');
    setSuggestedIcons(['Info', 'Wifi', 'ParkingCircle', 'Coffee']);
    setEditingAmenity(null);
  };

  const handleAdd = () => {
    resetForm();
    setIsAddDialogOpen(true);
  };

  const handleEdit = (amenity: Amenity) => {
    setEditingAmenity(amenity);
    setFormTitle(amenity.title);
    setFormDescription(amenity.description || '');
    setFormIcon(amenity.icon);
    setSuggestedIcons(getSuggestedIcons(amenity.title));
    setIsEditDialogOpen(true);
  };

  const handleDelete = (amenityId: string) => {
    setDeletingAmenityId(amenityId);
    setIsDeleteDialogOpen(true);
  };

  const confirmDelete = async () => {
    if (deletingAmenityId) {
      setIsSaving(true);
      try {
        const newAmenities = amenities.filter(a => a.id !== deletingAmenityId);
        setAmenities(newAmenities);
        
        // Save immediately to database
        if (onSave) {
          await onSave({ amenities: newAmenities });
          toast.success('Amenity deleted successfully');
        } else {
          toast.success('Amenity deleted successfully');
        }
      } catch (error) {
        console.error('Error deleting amenity:', error);
        toast.error('Failed to delete amenity');
      } finally {
        setIsSaving(false);
        setIsDeleteDialogOpen(false);
        setDeletingAmenityId(null);
      }
    }
  };

  const saveAmenity = async () => {
    if (!formTitle.trim()) {
      toast.error('Please enter a title');
      return;
    }

    setIsSaving(true);
    try {
      let newAmenities: Amenity[];
      
      if (editingAmenity) {
        // Update existing
        newAmenities = amenities.map(a =>
          a.id === editingAmenity.id
            ? { ...a, title: formTitle, icon: formIcon }
            : a
        );
        setAmenities(newAmenities);
        setIsEditDialogOpen(false);
      } else {
        // Add new
        const newAmenity: Amenity = {
          id: `amenity-${Date.now()}`,
          title: formTitle,
          icon: formIcon,
          order: amenities.length + 1,
        };
        newAmenities = [...amenities, newAmenity];
        setAmenities(newAmenities);
        setIsAddDialogOpen(false);
      }

      // Save immediately to database
      if (onSave) {
        await onSave({ amenities: newAmenities });
        toast.success(editingAmenity ? 'Amenity updated successfully' : 'Amenity added successfully');
      } else {
        toast.success(editingAmenity ? 'Amenity updated successfully' : 'Amenity added successfully');
      }
    } catch (error) {
      console.error('Error saving amenity:', error);
      toast.error('Failed to save amenity');
    } finally {
      setIsSaving(false);
      resetForm();
    }
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      if (onSave) {
        await onSave({ amenities });
      }
      toast.success('Additional information saved successfully');
    } catch (error) {
      console.error('Error saving additional info:', error);
      toast.error('Failed to save additional information');
    } finally {
      setIsSaving(false);
    }
  };

  const openIconPicker = () => {
    setIconSearchQuery('');
    setIsIconPickerOpen(true);
  };

  const selectIconFromPicker = (iconName: string) => {
    setFormIcon(iconName);
    setIsIconPickerOpen(false);
  };

  const filteredIcons = allIcons.filter(icon =>
    icon.toLowerCase().includes(iconSearchQuery.toLowerCase())
  );

  const IconPreview = ({ iconName, size = 24 }: { iconName: string; size?: number }) => {
    const IconComponent = getIconComponent(iconName);
    return <IconComponent size={size} />;
  };

  return (
    <Card className="border-[var(--admin-border)] shadow-sm overflow-hidden">
      <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
              <Info className="h-4 w-4" />
            </div>
            <div className="space-y-0.5 flex-1 min-w-0">
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                Additional Information
              </h2>
              <p className="text-xs text-slate-500">
                Add amenities and features that customers will see
              </p>
            </div>
          </div>
          <Button
            onClick={handleAdd}
            size="sm"
            className="w-full sm:w-auto text-xs font-medium h-9 rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
            disabled={isSaving}
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Add Amenity
          </Button>
        </div>
      </div>
      <CardContent className="px-4 sm:px-5 pb-4 sm:pb-5 pt-4">
        <div className="space-y-3 sm:space-y-4">
          {amenities.length === 0 ? (
            <div className="text-center py-10 px-4 text-slate-500 rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-canvas)]">
              <Info className="h-7 w-7 mx-auto text-[var(--admin-blue)]/40 mb-2" />
              <p className="text-xs sm:text-sm font-medium text-slate-600">No amenities added yet</p>
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">Click &quot;Add Amenity&quot; to configure your offerings</p>
            </div>
          ) : (
            <div className="space-y-2">
              {amenities.map((amenity) => (
                <div
                  key={amenity.id}
                  className="flex flex-col gap-1.5 rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2.5 sm:px-3.5 sm:py-2.5 text-xs sm:text-sm shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[var(--admin-blue)]/35 hover:shadow-[0_4px_12px_rgba(15,23,42,0.06)]"
                >
                  {/* Row 1: Icon | Title | Actions */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <GripVertical className="h-4 w-4 text-slate-300 cursor-move flex-shrink-0" />
                      <div className="flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] flex-shrink-0">
                        <IconPreview iconName={amenity.icon} size={15} />
                      </div>
                      <span className="text-xs sm:text-sm font-medium text-slate-800 truncate">
                        {amenity.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 flex-shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEdit(amenity)}
                        className="h-7 w-7 p-0 text-slate-500 hover:text-slate-800"
                        disabled={isSaving}
                        aria-label={`Edit ${amenity.title}`}
                      >
                        <Edit className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(amenity.id)}
                        className="h-7 w-7 p-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                        disabled={isSaving}
                        aria-label={`Delete ${amenity.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  {/* Row 2: Description */}
                  {amenity.description ? (
                    <div className="pl-9 sm:pl-10">
                      <p className="text-[11px] sm:text-xs text-slate-500 line-clamp-2 leading-relaxed">
                        {amenity.description}
                      </p>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}

        {/* Add/Edit Dialog */}
        <Dialog open={isAddDialogOpen || isEditDialogOpen} onOpenChange={(open) => {
          if (!open) {
            setIsAddDialogOpen(false);
            setIsEditDialogOpen(false);
            resetForm();
          }
        }}>
          <DialogContent className="max-w-lg sm:max-w-xl p-0 overflow-hidden border-[var(--admin-border)]">
            <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/50 to-white">
              <DialogHeader>
                <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  {editingAmenity ? 'Edit Amenity' : 'Add New Amenity'}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500">
                  The icon will be automatically selected based on your title.
                </DialogDescription>
              </DialogHeader>
            </div>

            <div className="space-y-4 px-4 sm:px-5 py-4">
              {/* Title with Icon Preview */}
              <div className="space-y-2">
                <Label htmlFor="title">Title</Label>
                <div className="flex items-center gap-3">
                  <Input
                    id="title"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g., Free WiFi, Free Parking"
                    className="flex-1 border-[var(--admin-border)] focus-visible:ring-[var(--admin-blue)]/25"
                  />
                  <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-[var(--admin-blue-soft)] text-[var(--admin-blue)] border border-[var(--admin-blue)]/25 flex-shrink-0">
                    <IconPreview iconName={formIcon} size={24} />
                  </div>
                </div>
              </div>

              {/* Suggested Icons */}
              <div className="space-y-2">
                <Label>Suggested Icons (click to change)</Label>
                <div className="flex items-center gap-2 flex-wrap">
                  {suggestedIcons.map((iconName) => (
                    <button
                      key={iconName}
                      onClick={() => setFormIcon(iconName)}
                      className={`flex items-center justify-center w-12 h-12 rounded-xl border-2 transition-all ${
                        formIcon === iconName
                          ? 'bg-[var(--admin-blue-soft)] border-[var(--admin-blue)] text-[var(--admin-blue)]'
                          : 'bg-[var(--admin-canvas)] border-[var(--admin-border)] text-slate-600 hover:border-[var(--admin-blue)]/35'
                      }`}
                    >
                      <IconPreview iconName={iconName} size={20} />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <DialogFooter className="px-4 sm:px-5 py-3 border-t border-[var(--admin-border)] bg-[var(--admin-canvas)]">
              <Button
                variant="outline"
                className="rounded-lg border-[var(--admin-border)]"
                onClick={() => {
                  setIsAddDialogOpen(false);
                  setIsEditDialogOpen(false);
                  resetForm();
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={saveAmenity}
                className="rounded-lg bg-[var(--admin-blue)] hover:bg-[var(--admin-blue-strong)] text-white"
              >
                {editingAmenity ? 'Update' : 'Add'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Icon Picker Dialog */}
        <Dialog open={isIconPickerOpen} onOpenChange={setIsIconPickerOpen}>
          <DialogContent className="max-w-4xl max-h-[80vh]">
            <DialogHeader>
              <DialogTitle>Choose an Icon</DialogTitle>
              <DialogDescription>
                Search and select the perfect icon for your amenity
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  value={iconSearchQuery}
                  onChange={(e) => setIconSearchQuery(e.target.value)}
                  placeholder="Search icons..."
                  className="pl-9"
                />
              </div>

              {/* Popular Icons */}
              {!iconSearchQuery && (
                <div>
                  <h4 className="text-sm font-medium text-slate-700 mb-2">Popular Icons</h4>
                  <div className="grid grid-cols-5 min-[480px]:grid-cols-8 sm:grid-cols-10 md:grid-cols-12 gap-2">
                    {popularIcons.map((iconName) => (
                      <button
                        key={iconName}
                        onClick={() => selectIconFromPicker(iconName)}
                        className={`flex items-center justify-center w-10 h-10 sm:w-12 sm:h-12 rounded-xl border-2 transition-all hover:scale-110 ${
                          formIcon === iconName
                            ? 'bg-[var(--admin-blue-soft)] border-[var(--admin-blue)] text-[var(--admin-blue)]'
                            : 'bg-[var(--admin-canvas)] border-[var(--admin-border)] text-slate-600 hover:border-[var(--admin-blue)]/35'
                        }`}
                        title={iconName}
                      >
                        <IconPreview iconName={iconName} size={18} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* All Icons */}
              <div className="overflow-y-auto max-h-96">
                <h4 className="text-sm font-medium text-slate-700 mb-2">
                  {iconSearchQuery ? 'Search Results' : 'All Icons'} ({filteredIcons.length})
                </h4>
                <div className="grid grid-cols-5 min-[480px]:grid-cols-8 sm:grid-cols-10 md:grid-cols-12 gap-2">
                  {filteredIcons.map((iconName) => (
                    <button
                      key={iconName}
                      onClick={() => selectIconFromPicker(iconName)}
                      className={`flex items-center justify-center w-10 h-10 sm:w-12 sm:h-12 rounded-xl border-2 transition-all hover:scale-110 ${
                        formIcon === iconName
                          ? 'bg-[var(--admin-blue-soft)] border-[var(--admin-blue)] text-[var(--admin-blue)]'
                          : 'bg-[var(--admin-canvas)] border-[var(--admin-border)] text-slate-600 hover:border-[var(--admin-blue)]/35'
                      }`}
                      title={iconName}
                    >
                      <IconPreview iconName={iconName} size={18} />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsIconPickerOpen(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation */}
        <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Amenity?</AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This amenity will be permanently removed.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
}


