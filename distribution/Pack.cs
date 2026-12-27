using System;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;

class Pack {
    // Private material never enters the SPA, executable or ZIP.
    static void Main(string[] args) {
        if (args[0] == "zip") {
            ZipFile.CreateFromDirectory(args[1], args[2]);
            return;
        }
        var keyDir = args[1];
        var secret = Path.Combine(keyDir, "release.dpapi");
        var pub = Path.Combine(keyDir, "release.pub");
        Directory.CreateDirectory(keyDir);
        using (var rsa = new RSACryptoServiceProvider(3072, new CspParameters(24))) {
            rsa.PersistKeyInCsp = false;
            if (args[0] == "init") {
                if (File.Exists(secret) || File.Exists(pub)) throw new InvalidOperationException("Key already exists.");
                File.WriteAllBytes(secret, ProtectedData.Protect(rsa.ExportCspBlob(true), null, DataProtectionScope.CurrentUser));
                File.WriteAllText(pub, rsa.ToXmlString(false));
                return;
            }
            rsa.ImportCspBlob(ProtectedData.Unprotect(File.ReadAllBytes(secret), null, DataProtectionScope.CurrentUser));
            if (rsa.ToXmlString(false) != File.ReadAllText(pub)) throw new InvalidDataException("Key mismatch.");
            using (var buffer = new MemoryStream()) {
                using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, true)) {
                    var root = Path.GetFullPath(args[2]) + Path.DirectorySeparatorChar;
                    foreach (var file in Directory.GetFiles(root, "*", SearchOption.AllDirectories))
                        zip.CreateEntryFromFile(file, file.Substring(root.Length).Replace('\\','/'));
                    zip.CreateEntryFromFile(args[3], "release.json");
                }
                var bytes = buffer.ToArray();
                var signature = rsa.SignData(bytes, CryptoConfig.MapNameToOID("SHA256"));
                using (var output = File.Create(args[4])) {
                    output.Write(signature, 0, signature.Length);
                    output.Write(bytes, 0, bytes.Length);
                }
            }
        }
    }
}
