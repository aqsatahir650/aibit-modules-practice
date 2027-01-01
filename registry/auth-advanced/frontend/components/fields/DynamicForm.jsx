import React, { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import styles from '../../styles/auth.module.css';
import { buildClientDynamicSchema } from '../../validation/dynamicFormSchema.js';
import {
  TextInput,
  EmailInput,
  UsernameInput,
  PhoneInput,
  PasswordInput,
  ConfirmPasswordInput,
  CheckboxField,
  SelectField,
  DateField,
} from './Inputs.jsx';
import { FormError, LoadingSpinner } from '../ui/Feedback.jsx';

export function FormField({ field, register, error, watchValues, passwordPolicy }) {
  if (field.hidden) return null;

  if (field.dependsOn && field.dependsOn.operator === 'truthy') {
    const depVal = watchValues?.[field.dependsOn.field];
    if (!depVal) return null;
  }

  const reg = register(field.name);
  const common = {
    name: field.name,
    label: field.defaultLabel,
    placeholder: field.placeholder || '',
    required: Boolean(field.required),
    readOnly: Boolean(field.readOnly),
    autoComplete: field.autoComplete,
    error,
    registerProps: reg,
  };

  let control = null;
  switch (field.type) {
    case 'email':
      control = <EmailInput {...common} />;
      break;
    case 'username':
      control = <UsernameInput {...common} />;
      break;
    case 'phone':
      control = <PhoneInput {...common} />;
      break;
    case 'password':
      control = (
        <PasswordInput
          {...common}
          showStrength={true}
          passwordValue={watchValues?.[field.name] || ''}
          policy={passwordPolicy}
        />
      );
      break;
    case 'confirmPassword':
      control = <ConfirmPasswordInput {...common} />;
      break;
    case 'checkbox':
      control = <CheckboxField {...common} />;
      break;
    case 'select':
      control = <SelectField {...common} options={field.allowedValues || []} />;
      break;
    case 'date':
      control = <DateField {...common} />;
      break;
    default:
      control = <TextInput {...common} />;
      break;
  }

  return (
    <div className={field.colSpan === 1 ? styles.colSpan1 : styles.colSpan2}>
      {control}
    </div>
  );
}

export function DynamicForm({
  fields = [],
  passwordPolicy = {},
  initialValues = {},
  submitLabel = 'Submit',
  loading = false,
  serverError = null,
  onSubmit,
  extraFooter = null,
}) {
  const schema = useMemo(() => buildClientDynamicSchema(fields, passwordPolicy), [fields, passwordPolicy]);

  const defaultValues = useMemo(() => {
    const vals = {};
    for (const f of fields) {
      vals[f.name] = initialValues[f.name] !== undefined ? initialValues[f.name] : (f.defaultValue ?? (f.type === 'checkbox' ? false : ''));
    }
    return vals;
  }, [fields, initialValues]);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const watchValues = watch();
  const busy = loading || isSubmitting;

  return (
    <form className={styles.form} onSubmit={handleSubmit(onSubmit)} noValidate>
      <FormError message={serverError} />
      <div className={styles.grid}>
        {fields.map((field) => (
          <FormField
            key={field.name}
            field={field}
            register={register}
            error={errors[field.name]?.message}
            watchValues={watchValues}
            passwordPolicy={passwordPolicy}
          />
        ))}
      </div>
      {extraFooter}
      <button type="submit" className={styles.primaryBtn} disabled={busy}>
        {busy ? <LoadingSpinner label="Submitting..." /> : submitLabel}
      </button>
    </form>
  );
}
