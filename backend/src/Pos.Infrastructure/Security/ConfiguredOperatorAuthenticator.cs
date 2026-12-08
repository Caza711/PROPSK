using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Options;
using Pos.Application.Auth;
using Pos.Application.Common;

namespace Pos.Infrastructure.Security;

public sealed class OperatorCredential
{
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    /// <summary>Rol del operador: "Admin" o "Cashier" (valor por defecto si se omite).</summary>
    public string Role { get; set; } = OperatorRoles.Cashier;
}

/// <summary>
/// Operadores del POS definidos por configuración (sección "Auth"). Las contraseñas viven en
/// user-secrets o variables de entorno, nunca en el repositorio.
/// </summary>
public sealed class OperatorsOptions
{
    public const string SectionName = "Auth";

    public List<OperatorCredential> Operators { get; set; } = [];
}

/// <summary>Adaptador de <see cref="IOperatorAuthenticator"/> y <see cref="IOperatorDirectory"/> sobre configuración + altas administrativas en memoria.</summary>
public sealed class ConfiguredOperatorAuthenticator(IOptions<OperatorsOptions> options) : IOperatorAuthenticator, IOperatorDirectory
{
    private readonly Lock _sync = new();
    private readonly List<OperatorCredential> _addedOperators = [];

    private IEnumerable<OperatorCredential> AllOperatorsUnlocked() =>
        options.Value.Operators.Concat(_addedOperators);

    public bool IsValid(string username, string password)
    {
        OperatorCredential? found;
        lock (_sync)
        {
            found = AllOperatorsUnlocked().FirstOrDefault(o =>
                string.Equals(o.Username, username, StringComparison.OrdinalIgnoreCase));
        }

        if (found is null || found.Password.Length == 0)
            return false;

        // Comparación de tiempo constante para no filtrar información por la duración de la respuesta.
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(found.Password), Encoding.UTF8.GetBytes(password));
    }

    /// <summary>Devuelve el rol configurado para el usuario; null si no se encuentra.</summary>
    public string? GetRole(string username)
    {
        lock (_sync)
        {
            var found = AllOperatorsUnlocked().FirstOrDefault(o =>
                string.Equals(o.Username, username, StringComparison.OrdinalIgnoreCase));
            return found?.Role ?? OperatorRoles.Cashier;
        }
    }

    public IReadOnlyList<OperatorSummary> List()
    {
        lock (_sync)
        {
            return AllOperatorsUnlocked()
                .Where(o => !string.IsNullOrWhiteSpace(o.Username))
                .Select(o => new OperatorSummary(o.Username, string.IsNullOrWhiteSpace(o.Role) ? OperatorRoles.Cashier : o.Role))
                .OrderBy(o => o.Role, StringComparer.OrdinalIgnoreCase)
                .ThenBy(o => o.Username, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }
    }

    public OperatorSummary Create(string username, string password, string role)
    {
        lock (_sync)
        {
            var exists = AllOperatorsUnlocked().Any(o =>
                string.Equals(o.Username, username, StringComparison.OrdinalIgnoreCase));
            if (exists)
                throw new ValidationException("auth.user_exists", $"El usuario «{username}» ya existe.");

            var created = new OperatorCredential
            {
                Username = username,
                Password = password,
                Role = role,
            };
            _addedOperators.Add(created);
            return new OperatorSummary(created.Username, created.Role);
        }
    }
}
