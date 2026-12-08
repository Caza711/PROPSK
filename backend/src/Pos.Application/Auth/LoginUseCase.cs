using Pos.Application.Common;

namespace Pos.Application.Auth;

/// <summary>Puerto de salida: verifica las credenciales de un operador del POS.</summary>
public interface IOperatorAuthenticator
{
    bool IsValid(string username, string password);
    /// <summary>Devuelve el rol del operador autenticado; null si el usuario no existe.</summary>
    string? GetRole(string username);
}

/// <summary>Puerto de salida: emite el token de acceso del operador.</summary>
public interface ITokenIssuer
{
    LoginResult Issue(string username, string role);
}

public sealed record LoginRequest(string? Username, string? Password);

public sealed record LoginResult(string Token, DateTimeOffset ExpiresAt, string Username, string Role);

/// <summary>Autenticación del operador: POST /api/auth/login.</summary>
public sealed class LoginUseCase(IOperatorAuthenticator authenticator, ITokenIssuer tokens)
{
    public LoginResult Execute(LoginRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrEmpty(request.Password))
            throw new ValidationException("auth.credentials_required", "Ingrese usuario y contraseña.");

        var username = request.Username.Trim();
        if (!authenticator.IsValid(username, request.Password))
            throw new AuthenticationFailedException("auth.invalid_credentials", "Usuario o contraseña incorrectos.");

        var role = authenticator.GetRole(username) ?? OperatorRoles.Cashier;
        return tokens.Issue(username, role);
    }
}

public sealed record OperatorSummary(string Username, string Role);

public sealed record CreateOperatorRequest(string? Username, string? Password, string? Role);

/// <summary>Puerto de salida: directorio administrativo de operadores del POS.</summary>
public interface IOperatorDirectory
{
    IReadOnlyList<OperatorSummary> List();
    OperatorSummary Create(string username, string password, string role);
}

/// <summary>Caso de uso administrativo: listar y crear operadores del POS (Admin o Cashier).</summary>
public sealed class ManageOperatorsUseCase(IOperatorDirectory directory)
{
    public IReadOnlyList<OperatorSummary> List() => directory.List();

    public OperatorSummary Create(CreateOperatorRequest request)
    {
        var username = request.Username?.Trim() ?? string.Empty;
        if (username.Length is < 3 or > 40 || !username.All(c => char.IsLetterOrDigit(c) || c is '.' or '_' or '-'))
            throw new ValidationException("auth.invalid_username", "El usuario debe tener entre 3 y 40 caracteres (letras, números, punto, guion o guion bajo).");

        var password = request.Password ?? string.Empty;
        if (password.Length is < 4 or > 100)
            throw new ValidationException("auth.invalid_password", "La contraseña debe tener entre 4 y 100 caracteres.");

        var normalizedRole = string.Equals(request.Role?.Trim(), OperatorRoles.Admin, StringComparison.OrdinalIgnoreCase)
            ? OperatorRoles.Admin
            : string.Equals(request.Role?.Trim(), OperatorRoles.Cashier, StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(request.Role)
                ? OperatorRoles.Cashier
                : throw new ValidationException("auth.invalid_role", "El rol debe ser Admin o Cashier.");

        return directory.Create(username, password, normalizedRole);
    }
}
