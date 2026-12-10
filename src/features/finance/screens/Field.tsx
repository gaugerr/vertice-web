import type { InputHTMLAttributes } from 'react';

// Campo de texto de formulário do Financeiro (mesma estrutura de <label> do app antigo).
export function Field({
  label,
  name,
  value = '',
  type = 'text',
  ...rest
}: {
  label: string;
  name: string;
  value?: string;
  type?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'type' | 'defaultValue'>) {
  return (
    <label className={`field-${name}`}>
      {label}
      <input name={name} type={type} defaultValue={value} {...rest} />
    </label>
  );
}
