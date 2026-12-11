' Jalankan Server MEDCORE RM di Background (Port 4004)
Option Explicit

Dim WshShell, fso, projectDir, launchScript, nodeExe, req, isRunning, statusCode

Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

projectDir = fso.GetParentFolderName(WScript.ScriptFullName)
launchScript = fso.BuildPath(projectDir, "scripts\launch-medika.mjs")
nodeExe = "C:\Program Files\nodejs\node.exe"
If Not fso.FileExists(nodeExe) Then
    nodeExe = "node.exe"
End If

isRunning = False
On Error Resume Next
Set req = CreateObject("MSXML2.ServerXMLHTTP.6.0")
req.open "GET", "http://127.0.0.1:4004/api/store", False
req.setTimeouts 1000, 1000, 1000, 1000
req.send
If Err.Number = 0 Then
    statusCode = req.status
    If Err.Number = 0 Then
        If statusCode = 200 Then
            isRunning = True
        End If
    End If
End If
On Error GoTo 0

If Not isRunning Then
    WshShell.CurrentDirectory = projectDir
    WshShell.Run """" & nodeExe & """ """ & launchScript & """ --headless", 0, True
End If
