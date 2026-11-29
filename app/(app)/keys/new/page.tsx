import { requireAdmin } from "@/lib/auth";
import AddKeysForm from "./AddKeysForm";

export default async function NewKeysPage() {
  await requireAdmin();
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Thêm key</h1>
          <p className="sub">Chọn loại mô hình, rồi điền endpoint và key. Region và TPM sẽ được tự phát hiện sau khi lưu.</p>
        </div>
      </div>
      <AddKeysForm />
    </>
  );
}
