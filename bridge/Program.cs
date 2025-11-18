using System;
using System.Text;
using System.Text.Json;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace BPacBridge
{
    class Program
    {
        static void Main(string[] args)
        {
            // Enable COM support
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                // Read commands from stdin, write results to stdout
                string? line;
                while ((line = Console.ReadLine()) != null)
                {
                    try
                    {
                        var command = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(line);
                        
                        if (command == null || !command.ContainsKey("action"))
                        {
                            WriteError("Invalid command: missing 'action' field");
                            continue;
                        }

                        string action = command["action"].GetString() ?? "";
                        
                        switch (action)
                        {
                            case "getPrinters":
                                HandleGetPrinters();
                                break;
                            
                            case "print":
                                HandlePrint(command);
                                break;
                            
                            case "preview":
                                HandlePreview(command);
                                break;
                            
                            case "export":
                                HandleExport(command);
                                break;
                            
                            default:
                                WriteError($"Unknown action: {action}");
                                break;
                        }
                    }
                    catch (Exception ex)
                    {
                        WriteError($"Error processing command: {ex.Message}");
                    }
                }
            }
            else
            {
                WriteError("This application only runs on Windows");
            }
        }

        static bool IsPhysicallyOnline(dynamic doc, string printerName)
        {
            try
            {
                // Set the printer first
                if (!doc.SetPrinter(printerName, false))
                {
                    return false;
                }
                
                // Try to get media name - this requires actual communication with the printer
                // GetMediaName returns empty string if:
                // 1. Printer is physically offline/unreachable
                // 2. Printer has no tape cartridge installed
                // 3. Media bay door is open
                // This is a limitation of the b-PAC SDK - we can only verify printers with media loaded
                string mediaName = doc.Printer.GetMediaName();
                
                // Non-empty media name means printer is online AND has media installed
                return !string.IsNullOrEmpty(mediaName);
            }
            catch
            {
                // Exception means printer didn't respond - offline
                return false;
            }
        }

        static void HandleGetPrinters()
        {
            try
            {
                Type docType = Type.GetTypeFromProgID("bpac.Document");
                if (docType == null)
                {
                    WriteError("b-PAC SDK not installed");
                    return;
                }

                dynamic doc = Activator.CreateInstance(docType);
                
                // GetInstalledPrinters returns a COM SAFEARRAY
                object[] printerNames = (object[])doc.Printer.GetInstalledPrinters();
                
                var printers = new List<object>();
                foreach (var name in printerNames)
                {
                    string printerName = name.ToString() ?? "";
                    
                    bool isOnline = false;
                    bool isSupported = false;
                    string mediaName = "";
                    
                    try
                    {
                        // Check b-PAC support first
                        isSupported = doc.Printer.IsPrinterSupported(printerName);
                        
                        // Check both IsPrinterOnline() and GetMediaName() to determine true connectivity
                        // - IsPrinterOnline() alone returns true if driver exists (unreliable for physical status)
                        // - GetMediaName() queries hardware (reliable for USB/Wireless, not for Bluetooth)
                        // - Require BOTH to be truthy for accurate online status
                        bool driverOnline = doc.Printer.IsPrinterOnline(printerName);
                        
                        if (doc.SetPrinter(printerName, false))
                        {
                            try
                            {
                                mediaName = doc.Printer.GetMediaName();
                            }
                            catch
                            {
                                mediaName = "";
                            }
                        }
                        
                        // Printer is online only if driver reports online AND we can query media
                        isOnline = driverOnline && !string.IsNullOrEmpty(mediaName);
                    }
                    catch
                    {
                        isSupported = false;
                        isOnline = false;
                        mediaName = "";
                    }
                    
                    printers.Add(new
                    {
                        name = printerName,
                        online = isOnline,
                        supported = isSupported,
                        mediaName = mediaName
                    });
                }

                var result = new
                {
                    success = true,
                    printers = printers,
                    totalFound = printers.Count
                };

                WriteSuccess(result);
            }
            catch (Exception ex)
            {
                WriteError($"Error getting printers: {ex.Message}");
            }
        }

        static void HandlePrint(Dictionary<string, JsonElement> command)
        {
            try
            {
                string templatePath = command["templatePath"].GetString() ?? "";
                var data = JsonSerializer.Deserialize<Dictionary<string, string>>(command["data"].GetRawText()) ?? new Dictionary<string, string>();
                string printerName = command.ContainsKey("printer") ? (command["printer"].GetString() ?? "") : "";
                int copies = command.ContainsKey("copies") ? command["copies"].GetInt32() : 1;

                Type docType = Type.GetTypeFromProgID("bpac.Document");
                if (docType == null)
                {
                    WriteError("b-PAC SDK not installed");
                    return;
                }

                dynamic doc = Activator.CreateInstance(docType);

                if (!doc.Open(templatePath))
                {
                    WriteError($"Failed to open template: {templatePath}");
                    return;
                }

                // Set data for each field
                foreach (var kvp in data)
                {
                    try
                    {
                        dynamic obj = doc.GetObject(kvp.Key);
                        if (obj != null)
                        {
                            obj.Text = kvp.Value;
                        }
                    }
                    catch
                    {
                        // Field not found, continue
                    }
                }

                // Set printer if specified
                if (!string.IsNullOrEmpty(printerName))
                {
                    doc.SetPrinter(printerName, true);
                }

                // Print
                doc.StartPrint("", 0);
                doc.PrintOut(copies, 0);
                doc.EndPrint();
                doc.Close();

                WriteSuccess(new { success = true, message = "Print completed successfully" });
            }
            catch (Exception ex)
            {
                WriteError($"Print error: {ex.Message}");
            }
        }

        static void HandlePreview(Dictionary<string, JsonElement> command)
        {
            try
            {
                string templatePath = command["templatePath"].GetString() ?? "";
                var data = JsonSerializer.Deserialize<Dictionary<string, string>>(command["data"].GetRawText()) ?? new Dictionary<string, string>();

                Type docType = Type.GetTypeFromProgID("bpac.Document");
                if (docType == null)
                {
                    WriteError("b-PAC SDK not installed");
                    return;
                }

                dynamic doc = Activator.CreateInstance(docType);

                if (!doc.Open(templatePath))
                {
                    WriteError($"Failed to open template: {templatePath}");
                    return;
                }

                // Set data for each field
                foreach (var kvp in data)
                {
                    try
                    {
                        dynamic obj = doc.GetObject(kvp.Key);
                        if (obj != null)
                        {
                            obj.Text = kvp.Value;
                        }
                    }
                    catch { }
                }

                // Get image data
                var imageData = doc.GetImageData(1, 0, 0);
                doc.Close();

                WriteSuccess(new
                {
                    success = true,
                    imageData = imageData,
                    message = "Preview generated successfully"
                });
            }
            catch (Exception ex)
            {
                WriteError($"Preview error: {ex.Message}");
            }
        }

        static void HandleExport(Dictionary<string, JsonElement> command)
        {
            try
            {
                string templatePath = command["templatePath"].GetString() ?? "";
                var data = JsonSerializer.Deserialize<Dictionary<string, string>>(command["data"].GetRawText()) ?? new Dictionary<string, string>();
                string format = command["format"].GetString() ?? "BMP";
                string outputPath = command["outputPath"].GetString() ?? "";

                Type docType = Type.GetTypeFromProgID("bpac.Document");
                if (docType == null)
                {
                    WriteError("b-PAC SDK not installed");
                    return;
                }

                dynamic doc = Activator.CreateInstance(docType);

                if (!doc.Open(templatePath))
                {
                    WriteError($"Failed to open template: {templatePath}");
                    return;
                }

                // Set data for each field
                foreach (var kvp in data)
                {
                    try
                    {
                        dynamic obj = doc.GetObject(kvp.Key);
                        if (obj != null)
                        {
                            obj.Text = kvp.Value;
                        }
                    }
                    catch { }
                }

                // Export based on format
                int exportType = format.ToUpper() switch
                {
                    "BMP" => 0,
                    "JPG" => 1,
                    "JPEG" => 1,
                    "PNG" => 2,
                    "PDF" => 4,
                    _ => 0
                };

                if (!doc.Export(exportType, outputPath, 300))
                {
                    WriteError($"Failed to export to {outputPath}");
                    doc.Close();
                    return;
                }

                doc.Close();

                WriteSuccess(new
                {
                    success = true,
                    path = outputPath,
                    message = "Export completed successfully"
                });
            }
            catch (Exception ex)
            {
                WriteError($"Export error: {ex.Message}");
            }
        }

        static void WriteSuccess(object result)
        {
            var json = JsonSerializer.Serialize(result);
            Console.WriteLine(json);
            Console.Out.Flush();
        }

        static void WriteError(string message)
        {
            var error = new { success = false, error = message };
            var json = JsonSerializer.Serialize(error);
            Console.WriteLine(json);
            Console.Out.Flush();
        }
    }
}
