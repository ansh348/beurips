using System.Text;

namespace BeurIPS.Api.Infrastructure;

/// <summary>
/// Paper PDFs live on disk; paper_version.file_path holds the path relative to the storage
/// folder (for example papers/42/v2.pdf).
/// </summary>
public sealed class Storage(string root)
{
    public const long MaxBytes = 20 * 1024 * 1024;

    public async Task<string> SavePdf(int paperId, int versionNo, IFormFile file)
    {
        if (file.Length == 0) throw ApiError.BadRequest("The PDF file is empty.");
        if (file.Length > MaxBytes) throw ApiError.BadRequest("The PDF must be 20 MB or smaller.");
        if (!file.FileName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
            throw ApiError.BadRequest("Only PDF files can be uploaded.");

        await using var input = file.OpenReadStream();
        var header = new byte[5];
        var read = await input.ReadAsync(header);
        if (read < 5 || Encoding.ASCII.GetString(header) != "%PDF-")
            throw ApiError.BadRequest("The file is not a valid PDF.");
        input.Position = 0;

        var relative = $"papers/{paperId}/v{versionNo}.pdf";
        var full = Full(relative);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        await using var output = File.Create(full);
        await input.CopyToAsync(output);
        return relative;
    }

    public void Delete(string relative)
    {
        try { File.Delete(Full(relative)); } catch { /* best effort */ }
    }

    public string? Existing(string relative)
    {
        var full = Full(relative);
        return File.Exists(full) ? full : null;
    }

    private string Full(string relative)
    {
        var full = Path.GetFullPath(Path.Combine(root, relative));
        if (!full.StartsWith(Path.GetFullPath(root), StringComparison.OrdinalIgnoreCase))
            throw ApiError.BadRequest("Invalid file path.");
        return full;
    }
}

/// <summary>
/// A one-page PDF with a few lines of text. The demo data refers to PDFs that were never
/// uploaded; they are served as this placeholder so that "Open PDF" always works.
/// </summary>
public static class PlaceholderPdf
{
    public static byte[] Create(IEnumerable<string> lines)
    {
        var content = new StringBuilder("BT /F1 20 Tf 72 740 Td 26 TL\n");
        var first = true;
        foreach (var line in lines)
        {
            content.Append('(').Append(Escape(line)).Append(") Tj T*\n");
            if (first) { content.Append("/F1 12 Tf 18 TL\n"); first = false; }
        }
        content.Append("ET");
        var stream = content.ToString();

        string[] objects =
        [
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
            $"<< /Length {Latin1.GetByteCount(stream)} >>\nstream\n{stream}\nendstream",
        ];

        var pdf = new StringBuilder("%PDF-1.4\n");
        var offsets = new List<int>();
        for (var i = 0; i < objects.Length; i++)
        {
            offsets.Add(Latin1.GetByteCount(pdf.ToString()));
            pdf.Append($"{i + 1} 0 obj\n{objects[i]}\nendobj\n");
        }
        var xref = Latin1.GetByteCount(pdf.ToString());
        pdf.Append($"xref\n0 {objects.Length + 1}\n0000000000 65535 f \n");
        foreach (var o in offsets) pdf.Append($"{o:D10} 00000 n \n");
        pdf.Append($"trailer\n<< /Size {objects.Length + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");
        return Latin1.GetBytes(pdf.ToString());
    }

    private static readonly Encoding Latin1 = Encoding.Latin1;

    private static string Escape(string s)
    {
        // Helvetica with WinAnsiEncoding covers Latin-1; replace the Turkish letters it lacks.
        var map = new Dictionary<char, char> { ['ı'] = 'i', ['İ'] = 'I', ['ş'] = 's', ['Ş'] = 'S', ['ğ'] = 'g', ['Ğ'] = 'G' };
        var sb = new StringBuilder();
        foreach (var ch in s)
        {
            var c = map.GetValueOrDefault(ch, ch);
            if (c is '(' or ')' or '\\') sb.Append('\\');
            sb.Append(c > 255 ? '?' : c);
        }
        return sb.ToString();
    }
}
