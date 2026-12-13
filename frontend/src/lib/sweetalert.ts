type PromptOptions = {
  title: string;
  text?: string;
  placeholder?: string;
  confirmButtonText?: string;
  danger?: boolean;
};

type ConfirmOptions = {
  title: string;
  text?: string;
  confirmButtonText?: string;
  danger?: boolean;
};

const BRAND = "#2f7d46";
const DANGER = "#b91c1c";
const CANCEL = "#6b7280";

async function loadSwal() {
  const { default: Swal } = await import("sweetalert2");
  return Swal;
}

export async function sweetPrompt({
  title,
  text,
  placeholder,
  confirmButtonText = "Confirm",
  danger = false,
}: PromptOptions): Promise<string | null> {
  const Swal = await loadSwal();
  const result = await Swal.fire({
    title,
    text,
    input: "text",
    inputValue: "",
    inputPlaceholder: placeholder,
    showCancelButton: true,
    confirmButtonText,
    cancelButtonText: "Cancel",
    confirmButtonColor: danger ? DANGER : BRAND,
    cancelButtonColor: CANCEL,
    reverseButtons: true,
    heightAuto: false,
  });
  if (!result.isConfirmed) return null;
  return typeof result.value === "string" ? result.value : "";
}

export async function sweetConfirm({
  title,
  text,
  confirmButtonText = "Confirm",
  danger = false,
}: ConfirmOptions): Promise<boolean> {
  const Swal = await loadSwal();
  const result = await Swal.fire({
    title,
    text,
    icon: danger ? "warning" : "question",
    showCancelButton: true,
    confirmButtonText,
    cancelButtonText: "Cancel",
    confirmButtonColor: danger ? DANGER : BRAND,
    cancelButtonColor: CANCEL,
    reverseButtons: true,
    focusCancel: danger,
    heightAuto: false,
  });
  return result.isConfirmed;
}
