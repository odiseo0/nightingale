import { forwardRef, type SelectHTMLAttributes } from "react";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** Opciones declarativas opcionales; si se omiten, se usan los `children`. */
  options?: SelectOption[];
  /** Opción vacía inicial cuando se pasa `options`. */
  placeholder?: string;
}

/**
 * Selector general estilizado mediante `appearance: base-select` (con respaldo
 * nativo del navegador en entornos sin soporte).
 */
const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { options, placeholder, className, children, ...rest },
  ref,
) {
  const classes = ["ng-select", className].filter(Boolean).join(" ");

  return (
    <select ref={ref} className={classes} {...rest}>
      {options ? (
        <>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </>
      ) : (
        children
      )}
    </select>
  );
});

export default Select;
